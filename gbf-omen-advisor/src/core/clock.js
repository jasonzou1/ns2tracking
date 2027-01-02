/**
 * 时间的写法。
 */
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** 隔了多久，例如「5 分钟前」。 */
export function formatAgo(at, now) {
  const passed = now - at;
  if (passed < MINUTE) return '刚刚';
  if (passed < HOUR) return `${Math.floor(passed / MINUTE)} 分钟前`;
  if (passed < DAY) return `${Math.floor(passed / HOUR)} 小时前`;
  return `${Math.floor(passed / DAY)} 天前`;
}

/** 刚刚发生的事，一分钟以内写到秒，例如「12 秒前」。 */
export function formatSince(at, now) {
  const seconds = Math.floor((now - at) / 1000);
  return seconds >= 5 && seconds < 60 ? `${seconds} 秒前` : formatAgo(at, now);
}

/** 还剩多久，例如「1 小时 5 分」。不足一分钟的算一分钟。 */
export function formatLeft(milliseconds) {
  const minutes = Math.max(1, Math.ceil(milliseconds / MINUTE));
  const [hours, rest] = [Math.floor(minutes / 60), minutes % 60];
  if (hours === 0) return `${rest} 分`;
  return rest === 0 ? `${hours} 小时` : `${hours} 小时 ${rest} 分`;
}

/** 用掉的时间，例如「3:05」「1:02:09」。 */
export function formatDuration(milliseconds) {
  const seconds = Math.max(0, Math.round(milliseconds / 1000));
  const [hours, minutes] = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60];
  const two = (value) => String(value).padStart(2, '0');
  return hours > 0 ? `${hours}:${two(minutes)}:${two(seconds % 60)}` : `${minutes}:${two(seconds % 60)}`;
}

/** 某一刻，用这台电脑的时区，例如「12:05」「1 月 2 日 12:05」。 */
export function formatMoment(at, now) {
  const [date, today] = [new Date(at), new Date(now)];
  const time = `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
  return date.toDateString() === today.toDateString() ? time : `${date.getMonth() + 1} 月 ${date.getDate()} 日 ${time}`;
}
