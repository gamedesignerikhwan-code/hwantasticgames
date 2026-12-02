/**
 * BOOMSIDE demo challenge entries (2026-11-20).
 *
 * The Steam demo's clear screen sends { code, email } here. This function hands
 * them to the challenge's Google Form, so every entry - from the game or from
 * the form itself - lands in one response sheet with Google's own timestamp,
 * which decides the first three.
 *
 * It exists so players in mainland China can enter: Google is blocked there,
 * this domain is not. It checks only the shape of the code (BS1-, the right
 * length); the signature is checked offline with ms-extreme's
 * tools/steam/clear-code.mjs, the same as for codes typed into the form.
 *
 * Each round has its own form, and this function picks the round by the time
 * an entry arrives (designer 2026-12-02: no deploy at the changeover, which
 * falls at 00:59 in Korea). From round 2 a round ends on the game day - 00:00
 * UTC on a Wednesday, the same moment the game's ranked weeks and launch
 * events turn over - and the next round starts the moment the last one ends.
 * Round table and the reasons: ms-extreme promo/demo-event/CHALLENGE_SCHEDULE.md.
 * The form's own "accepting responses" switch stays the final word: a closed
 * form is reported as closed even inside its window.
 */
const FORM_FIELDS = {
  consentText: 'We use your email only to contact winners and send keys, and delete it within 30 days after the event. I agree.',
  // Shown on the form's own pages; how the reply is told apart.
  doneText: 'Your entry is in.',
  closedText: 'not accepting entries',
};

/** A round runs from `opens` (inclusive) to `closes` (exclusive), UTC. */
const ROUNDS = [
  {
    // BOOMSIDE Challenge #1 (2026-11-25 to 12-15 23:59 Beijing time); the form opened 11-21.
    round: 1,
    opens: '2026-11-20T00:00:00Z',
    closes: '2026-12-15T15:59:00Z',
    id: '1FAIpQLSfCG80E_zsk13nKiyB5dI6H_dqIuGB-U3XWxyYLyCijB4U2AA',
    code: 'entry.489924890',
    email: 'entry.1732356815',
    consent: 'entry.480696173',
  },
  {
    // BOOMSIDE Challenge #2 (2026-12-16 00:59 KST to 2027-01-06 09:00 KST, 3 weeks).
    // The separate English entry form for round 2.
    round: 2,
    opens: '2026-12-15T15:59:00Z',
    closes: '2027-01-06T00:00:00Z',
    id: '1FAIpQLScKu-v5EPijzs2C_L4RPl9Y7b3Y86b0yLKeMyc6ZZQcNA3-Sw',
    code: 'entry.1630363381',
    email: 'entry.1339355579',
    consent: 'entry.73068129',
  },
];

/** The round open at a moment, or null between and after rounds. */
const roundAt = (now = new Date()) => {
  const t = now.getTime();
  return ROUNDS.find((r) => Date.parse(r.opens) <= t && t < Date.parse(r.closes)) ?? null;
};

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
/** Payload + 10-byte MAC, per code version (ms-extreme electron/clearCode.cjs). */
const CODE_BYTES = { 1: 26, 2: 29 };

/** Whether the text is a BS1 code of a known version and length (not whether it is genuine). */
const codeShapeOk = (code) => {
  const m = /^BS1-([0-9A-Z-]+)$/.exec(code);
  if (!m) return false;
  const chars = m[1].replace(/-/g, '');
  let bits = 0, value = 0;
  const bytes = [];
  for (const ch of chars) {
    const v = ALPHABET.indexOf(ch);
    if (v < 0) return false;
    value = (value << 5) | v; bits += 5;
    if (bits >= 8) { bytes.push((value >> (bits - 8)) & 255); bits -= 8; }
  }
  return bytes.length > 0 && CODE_BYTES[bytes[0]] === bytes.length;
};

const emailOk = (email) => email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

const readBody = async (req) => {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') { try { return JSON.parse(req.body); } catch { return {}; } }
  return {};
};

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') { res.status(405).json({ ok: false, reason: 'method' }); return; }

  const body = await readBody(req);
  const code = String(body.code ?? '').trim().toUpperCase();
  const email = String(body.email ?? '').trim();
  if (!codeShapeOk(code)) { res.status(400).json({ ok: false, reason: 'bad-code' }); return; }
  if (!emailOk(email)) { res.status(400).json({ ok: false, reason: 'bad-email' }); return; }

  const round = roundAt();
  if (!round) { res.status(409).json({ ok: false, reason: 'closed' }); return; }
  if (!round.id) {
    console.error(`[challenge] round ${round.round} is open but has no form yet`);
    res.status(502).json({ ok: false, reason: 'upstream' }); return;
  }

  const form = new URLSearchParams();
  form.set(round.code, code);
  form.set(round.email, email);
  form.set(round.consent, FORM_FIELDS.consentText);
  try {
    const reply = await fetch(`https://docs.google.com/forms/d/e/${round.id}/formResponse`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form.toString(),
      signal: AbortSignal.timeout(10000),
    });
    const page = await reply.text();
    if (page.includes(FORM_FIELDS.doneText)) { res.status(200).json({ ok: true }); return; }
    if (reply.url.includes('closedform') || page.includes(FORM_FIELDS.closedText) || page.includes('no longer accepting responses') || page.includes('더 이상 응답을 받지 않습니다')) {
      res.status(409).json({ ok: false, reason: 'closed' }); return;
    }
    console.error(`[challenge] round ${round.round}: unexpected form reply`, reply.status, reply.url);
    res.status(502).json({ ok: false, reason: 'upstream' });
  } catch (error) {
    console.error('[challenge] form request failed', error);
    res.status(502).json({ ok: false, reason: 'upstream' });
  }
};

// For checks outside Vercel (not a route): the round table and how a moment is read.
module.exports.ROUNDS = ROUNDS;
module.exports.roundAt = roundAt;
