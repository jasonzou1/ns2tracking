/**
 * 直接从资料库里选的东西怎么编号：「lib:资料库里的编号」，和自己的角色不会混。
 * 有几种样子可以选的，后面再写上选了第几种：「lib:Ultima_Sword_(Fire)#1.0.2」。
 */
const LISTED = 'lib:';

/** @param {string} entry 资料库里的编号 @param {number[]} [options] 每一项选了第几种 */
export const listedId = (entry, options = []) => LISTED + entry + (options.some(Boolean) ? `#${options.join('.')}` : '');

/** 是资料库里的哪一条，不是从资料库里选的就是 null。 @param {string} id */
export const entryIn = (id) => (id.startsWith(LISTED) ? id.slice(LISTED.length).split('#')[0] : null);

/** 每一项选了第几种，没写的都是第一种。 @param {string} id @returns {number[]} */
export const optionsIn = (id) => (id.split('#')[1] ?? '').split('.').map((each) => Number(each) || 0);
