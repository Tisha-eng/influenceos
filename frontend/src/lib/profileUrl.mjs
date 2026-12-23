export function profileUrl(value, platform) {
  if (typeof value !== 'string') return null;
  const input = value.trim();
  if (!input) return null;

  // Keep absolute web URLs intact; never create a relative or script link.
  if (/^https?:\/\//i.test(input)) {
    try {
      const url = new URL(input);
      return url.hostname && !url.username && !url.password ? input : null;
    } catch {
      return null;
    }
  }

  // Common social URLs may be pasted without a scheme.
  if (/^(?:(?:www|m)\.)?(?:instagram\.com|youtube\.com|youtu\.be|linkedin\.com)(?:[/?#]|$)/i.test(input)) {
    return `https://${input}`;
  }

  const handle = input.replace(/^@/, '');
  if (!/^[\p{L}\p{N}._-]+$/u.test(handle)) return null;
  const name = encodeURIComponent(handle);
  switch (String(platform || '').trim().toLowerCase()) {
    case 'instagram':
    case 'insta':
    case 'ig':
      return `https://www.instagram.com/${name}`;
    case 'yt':
    case 'youtube':
    case 'you tube':
      return `https://www.youtube.com/@${name}`;
    case 'linkedin':
    case 'li':
      return `https://www.linkedin.com/in/${name}`;
    default:
      return null;
  }
}
