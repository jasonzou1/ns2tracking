/**
 * 把找到的图片、动画存进数据库，一处出问题不连累其他的。
 */

/** 硬盘或者浏览器给的空间用完了。 @param {any} error */
export const isFull = (error) => error?.name === 'QuotaExceededError';

/**
 * 存一批东西。整批存不进去时一个一个来，只丢掉有问题的那几个。
 * @param {[string, any][]} entries
 * @param {(entries: [string, any][]) => Promise<void>} put 要么全部存好，要么一个都没存
 * @returns {Promise<Set<string>>} 没存进去的。一个都存不进去就不是某一张图的问题了，直接报错
 */
export async function saveEach(entries, put) {
  if (entries.length === 0) return new Set();
  try {
    await put(entries);
    return new Set();
  } catch (error) {
    if (isFull(error)) throw error;
  }
  const failed = new Set();
  let reason;
  for (const entry of entries) {
    try {
      await put([entry]);
    } catch (error) {
      if (isFull(error)) throw error;
      failed.add(entry[0]);
      reason = error;
    }
  }
  if (failed.size === entries.length) throw reason;
  return failed;
}

/**
 * 导入到一半停下来了，告诉玩家为什么、怎么办。
 * @param {any} error
 * @param {number} saved 停下来之前新存了几个
 */
export function describeFailure(error, saved) {
  const kept = saved > 0 ? `已经存好的 ${saved} 个照样能用。` : '';
  if (isFull(error)) return `硬盘空间不够，存不下了。${kept}空出一些地方，再导入一次会接着存。`;
  return `没能导完：${[error?.name, error?.message].filter(Boolean).join('，') || error}。${kept}把浏览器完全关掉再打开，再导入一次会接着存。还是不行的话，把这一行字发给我。`;
}
