// Ссылки на скриншоты контракта. Приходят из разных источников:
//   - контракты с сайта: details.attachments / screenshot_url (Discord CDN),
//   - контракты из Discord: attachment_urls (строки через перевод строки).
export function contractScreenshots(ct: any): string[] {
  if (!ct) return [];
  let details: any = ct.details;
  if (typeof details === 'string') {
    try { details = JSON.parse(details); } catch { details = {}; }
  }
  const raw: any[] = [
    ...(Array.isArray(details?.attachments) ? details.attachments : []),
    ct.screenshot_url,
  ];
  let legacy = ct.attachment_urls;
  if (typeof legacy === 'string' && legacy.trim().startsWith('[')) {
    try { legacy = JSON.parse(legacy); } catch { /* оставим как строку */ }
  }
  if (Array.isArray(legacy)) raw.push(...legacy);
  else if (typeof legacy === 'string') raw.push(...legacy.split(/[\n,]/));

  const urls = raw
    .map((u) => String(u || '').trim())
    .filter((u) => /^https?:\/\//.test(u));
  return [...new Set(urls)];
}
