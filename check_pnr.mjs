// Checks a PNR via RailKit and posts the result to a Telegram chat.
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

try {
  railkit.configure(RAILKIT_API_KEY);
  // The docs name this method two ways, so accept either.
  const check = railkit.checkPNRStatus ?? railkit.getPNRStatus;
  if (!check) throw new Error("RailKit SDK has no PNR method; check the docs for its name.");

  const result = await check(PNR);
  console.log("RailKit response:", JSON.stringify(result, null, 2));

  const data = result?.data ?? result;
  const lines = [`🚆 PNR ${PNR} status`, ""];
  // Field names are not documented on the public page, so print what we get.
  for (const [key, value] of Object.entries(data ?? {})) {
    if (value === null || value === undefined) continue;
    const shown = typeof value === "object" ? JSON.stringify(value) : String(value);
    lines.push(`${key}: ${shown}`);
  }
  await sendTelegram(lines.join("\n"));
  console.log("Sent to Telegram.");
} catch (err) {
  console.error("PNR check failed:", err);
  await sendTelegram(`⚠️ PNR ${PNR} check failed today: ${err?.message ?? err}`);
  process.exit(1);
}
