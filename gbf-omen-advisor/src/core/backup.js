/**
 * 备份文件：把存下来的资料整份导出，换电脑时可以恢复。
 */
export const BACKUP_FORMAT = 'gbf-omen-advisor-backup';

const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

/** @returns {Record<string, any>|null} 不是备份文件时是 null */
export function readBackup(text) {
  try {
    const { format, data } = JSON.parse(text);
    return format === BACKUP_FORMAT && isRecord(data) ? data : null;
  } catch {
    return null;
  }
}

/**
 * 只要认得的项目，而且种类要对得上：该是列表的是列表，该是对照表的是对照表。
 * @param {Record<string, any>} saved 备份里的
 * @param {Record<string, any>} blank 每一项空着时的样子
 */
export const restorable = (saved, blank) =>
  Object.fromEntries(Object.entries(saved).filter(([key, value]) => Object.hasOwn(blank, key) && isRecord(value) === isRecord(blank[key]) && Array.isArray(value) === Array.isArray(blank[key])));
