// Checks a PNR via RailKit and posts a readable summary to a Telegram chat.
import * as railkit from "railkit";

const { RAILKIT_API_KEY, TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID, PNR } = process.env;

for (const [name, value] of Object.entries({ RAILKIT_API_KEY, TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID, PNR })) {
  if (!value) {
    console.error(`Missing environment variable: ${name}`);
    process.exit(1);
  }
}

async function sendTelegram(text) {
  const res = await fetch(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: TELEGRAM_CHAT_ID, text: text.slice(0, 4000) }),
  });
  if (!res.ok) {
    console.error("Telegram error:", res.status, await res.text());
    process.exit(1);
  }
}

const MONTHS = { Jan: "Jan", Feb: "Feb", Mar: "Mar", Apr: "Apr", May: "May", Jun: "Jun", Jul: "Jul", Aug: "Aug", Sep: "Sep", Oct: "Oct", Nov: "Nov", Dec: "Dec" };

// "Jan 15, 2027 11:10:00 PM" -> "15 Jan 2027, 11:10 PM"
function niceDate(s) {
  const m = String(s ?? "").match(/^(\w{3}) (\d+), (\d{4}) (\d+:\d\d):\d\d (AM|PM)$/);
  return m ? `${m[2]} ${MONTHS[m[1]] ?? m[1]} ${m[3]}, ${m[4]} ${m[5]}` : String(s ?? "-");
}

const titleCase = (s) =>
  String(s ?? "").toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase())
    .replace(/\bExp\b/, "Express").replace(/\s+Jn\b/, "");

const CLASSES = { SL: "Sleeper", "3A": "AC 3 Tier", "2A": "AC 2 Tier", "1A": "AC First", CC: "AC Chair Car", "2S": "Second Sitting", EC: "Executive Chair" };
const BERTHS = { LB: "Lower berth", MB: "Middle berth", UB: "Upper berth", SL: "Side lower", SU: "Side upper" };

function describe(p) {
  const status = String(p?.status ?? "").toUpperCase();
  const num = p?.berthNo;
  if (status === "CNF") {
    const berth = BERTHS[p.berthCode] ? ` (${BERTHS[p.berthCode]})` : "";
    return { kind: "cnf", text: `✅ Confirmed - Coach ${p.coach || "?"}, Seat ${num}${berth}` };
  }
  if (status === "RAC") return { kind: "rac", text: `🟡 RAC ${num ?? ""}`.trim() + " (you can travel, seat shared)" };
  if (status.endsWith("WL")) return { kind: "wl", num, text: `⏳ Waiting list ${num ?? ""}`.trim() };
  return { kind: "other", text: p?.details || status || "-" };
}

function formatMessage(data) {
  const t = data.train ?? {};
  const j = data.journey ?? {};
  const cls = CLASSES[j.class] ? `${CLASSES[j.class]} (${j.class})` : j.class ?? "-";

  const passengers = (data.passengers ?? []).map((p) => ({
    name: String(p.serialNumber ?? "Passenger"),
    was: describe(p.booking),
    now: describe(p.current),
  }));

  let summary = "";
  if (passengers.length) {
    if (passengers.every((p) => p.now.kind === "cnf")) summary = "🎉 All tickets are confirmed!";
    else if (passengers.some((p) => p.now.kind === "cnf")) summary = "🙂 Some tickets are confirmed.";
    else if (passengers.some((p) => p.now.kind === "rac")) summary = "🟡 RAC - you can travel, seats may be shared.";
    else summary = "⏳ Not confirmed yet - still on the waiting list.";
  }

  const chart = String(data.chart?.status ?? "");
  const chartText = /not/i.test(chart) ? "⏳ Not prepared yet" : /prepared/i.test(chart) ? "✅ Prepared (final status)" : chart || "-";

  const lines = [
    `🚆 ${titleCase(t.name)} (${t.number ?? "-"})`,
    `📅 ${niceDate(j.dateOfJourney)}`,
    `📍 ${titleCase(j.source?.name)} → ${titleCase(j.destination?.name)}`,
    `💺 ${cls}`,
    "",
    summary,
    `📋 Chart: ${chartText}`,
    "",
  ];

  for (const p of passengers) {
    lines.push(`👤 ${p.name}`);
    lines.push(`   ${p.now.text}`);
    if (p.now.kind === "wl" && p.was.kind === "wl" && p.was.num && p.now.num) {
      const diff = p.was.num - p.now.num;
      if (diff > 0) lines.push(`   ⬆️ Moved up ${diff} places (was ${p.was.num})`);
      else if (diff < 0) lines.push(`   ⬇️ Moved down ${-diff} places (was ${p.was.num})`);
      else lines.push(`   No change since booking`);
    } else if (p.was.text !== p.now.text) {
      lines.push(`   Was: ${p.was.text.replace(/^\S+ /, "")}`);
    }
    lines.push("");
  }
  lines.push(`PNR: ${data.pnr ?? PNR}`);
  return lines.join("\n");
}

try {
  railkit.configure(RAILKIT_API_KEY);
  // The docs name this method two ways, so accept either.
  const check = railkit.checkPNRStatus ?? railkit.getPNRStatus;
  if (!check) throw new Error("RailKit SDK has no PNR method; check the docs for its name.");

  const result = await check(PNR);
  console.log("RailKit response:", JSON.stringify(result, null, 2));

  const data = result?.data ?? result;
  let message;
  try {
    message = formatMessage(data);
  } catch (formatErr) {
    console.error("Formatting failed, sending raw data:", formatErr);
    message = `🚆 PNR ${PNR}\n${JSON.stringify(data)}`;
  }
  await sendTelegram(message);
  console.log("Sent to Telegram.");
} catch (err) {
  console.error("PNR check failed:", err);
  await sendTelegram(`⚠️ PNR ${PNR} check failed today: ${err?.message ?? err}`);
  process.exit(1);
}
