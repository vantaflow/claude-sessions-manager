// Mise en page commune des e-mails de Kalyxo : bandeau sombre avec le logo, carte blanche, signature. Tableaux et styles en
// ligne seulement : les messageries (Outlook, Gmail) retirent le reste. Le texte seul reste toujours joint (billing.js).
const SITE = 'https://kalyxo.cc/sessions', LOGO = SITE + '/img/mail-logo.png';
const FONT = 'Arial,Helvetica,sans-serif', INK = '#1f1b18', ACCENT = '#b4532f', DIM = '#6f655d';
export const esc = v => String(v ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
export const para = html => `<p style="margin:0 0 16px">${html}</p>`;
export const link = (url, label) => `<a href="${esc(url)}" style="color:${ACCENT};font-weight:600">${esc(label)}</a>`;
export const button = (url, label) => `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:4px 0 20px"><tr><td style="background:#d97757;border-radius:10px"><a href="${esc(url)}" style="display:inline-block;padding:12px 22px;font:700 15px/1.2 ${FONT};color:${INK};text-decoration:none">${esc(label)}</a></td></tr></table>`;
export const badge = code => `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:4px 0 20px"><tr><td style="padding:14px 20px;border-radius:12px;background:#f8ede6;border:1px solid #e8c3a6;color:${INK};font:700 20px/1.3 'Courier New',monospace;letter-spacing:1px;word-break:break-all">${esc(code)}</td></tr></table>`;
const item = html => `<li style="margin:0 0 8px">${html}</li>`;
export const steps = list => `<ol style="margin:0 0 18px;padding-left:22px">${list.map(item).join('')}</ol>`;
export const rule = `<div style="border-top:1px solid #ece3dc;margin:22px 0"></div>`;

export function layout(title, inner, foot = '') {
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${esc(title)}</title></head>
<body style="margin:0;padding:0;background:#f4efeb">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4efeb"><tr><td align="center" style="padding:28px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px">
<tr><td style="background:${INK};border-radius:18px 18px 0 0;padding:18px 28px"><table role="presentation" cellpadding="0" cellspacing="0"><tr><td><img src="${LOGO}" width="44" height="44" alt="" style="display:block;border:0"></td><td style="padding-left:12px;font:700 20px/1.2 ${FONT};color:#ffffff">Kalyxo</td></tr></table></td></tr>
<tr><td style="background:#ffffff;padding:30px 28px 10px;font:400 16px/1.6 ${FONT};color:#2b2622"><h1 style="margin:0 0 18px;font:700 21px/1.3 ${FONT};color:${INK}">${esc(title)}</h1>${inner}</td></tr>
<tr><td style="background:#ffffff;border-radius:0 0 18px 18px;padding:6px 28px 26px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid #ece3dc"><tr><td style="padding-top:18px;width:52px"><img src="${LOGO}" width="40" height="40" alt="" style="display:block;border:0"></td><td style="padding-top:18px;font:400 13px/1.5 ${FONT};color:${DIM}"><b style="color:${INK}">Kalyxo</b><br><a href="${SITE}" style="color:${ACCENT};text-decoration:none">kalyxo.cc/sessions</a></td></tr></table></td></tr>
${foot ? `<tr><td align="center" style="padding:16px 8px;font:400 12px/1.5 ${FONT};color:${DIM}">${foot}</td></tr>` : ''}
</table></td></tr></table></body></html>`;
}
