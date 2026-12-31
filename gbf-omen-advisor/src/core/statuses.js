/**
 * 常见弱体状态的中日英写法对照。
 * 用来把预兆要求的状态（例如日文「灼熱」）和技能说明里的状态（可能是中文「灼热」）对上。
 */
const STATUSES = [
  { id: 'burn', label: '灼热', words: /灼熱|灼热|\bburn(?:ed|s|ing)?\b/i },
  { id: 'poison', label: '毒', words: /毒|\bpoison/i },
  { id: 'freeze', label: '冰结', words: /氷結|冰结|冻结|\bfroze|\bfreez|\bglaciat/i },
  { id: 'icePrison', label: '冰牢', words: /氷牢|冰牢/i },
  { id: 'blind', label: '暗闇', words: /暗闇|失明|致盲|命中率DOWN|\bblind/i },
  { id: 'charm', label: '魅了', words: /魅了|魅惑|\bcharm/i },
  { id: 'sleep', label: '睡眠', words: /睡眠|\bsleep|\basleep/i },
  { id: 'paralyze', label: '麻痹', words: /麻痺|麻痹|\bparaly[sz]/i },
  { id: 'petrify', label: '石化', words: /石化|\bpetrif/i },
  { id: 'fear', label: '恐惧', words: /恐怖|恐惧|恐慌|\bfear\b/i },
  { id: 'gravity', label: '最大CT增加', words: /グラビティ|重力|最大(?:CT|チャージターン|蓄力)[^/]*(?:増|增|UP)|\bgravity\b/i },
  { id: 'slow', label: '减速', words: /スロウ|减速|減速|缓速|\bslow/i },
  { id: 'elementDefDown', label: '属性防御DOWN', words: /[火水土風风光闇暗自]属性(?:の)?防御(?:力)?\S{0,4}DOWN|\b(?:fire|water|earth|wind|light|dark) def(?:ense)? down/i },
  { id: 'elementAtkDown', label: '属性攻击DOWN', words: /[火水土風风光闇暗自]属性(?:の)?(?:攻撃|攻击)(?:力)?\S{0,4}DOWN|\b(?:fire|water|earth|wind|light|dark) atk down/i },
  { id: 'defDown', label: '防御DOWN', words: /(?<!属性(?:の)?)(?:防御|攻防)(?:力)?\S{0,4}DOWN|(?<!(?:fire|water|earth|wind|light|dark) )\bdef(?:ense)? down/i },
  { id: 'atkDown', label: '攻击DOWN', words: /(?<!属性(?:の)?|[続续])(?:攻撃|攻击)(?:力)?(?:[・と和/]?防御(?:力)?)?\S{0,4}DOWN|攻防\S{0,4}DOWN|(?<!(?:fire|water|earth|wind|light|dark) )\batk down/i },
];

/** 文本里提到的弱体状态 id，按出现种类去重。 */
export function findStatuses(text) {
  return STATUSES.filter((status) => status.words.test(text)).map((status) => status.id);
}

export function statusLabel(id) {
  return STATUSES.find((status) => status.id === id)?.label ?? id;
}
