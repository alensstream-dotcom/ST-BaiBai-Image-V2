import type { HorizontalSlot } from '@/autoTag/frameGeometry';
import type { GenderKind } from './types';

export interface ActorNameBinding {
  id: string;
  canonical: string;
  aliases: readonly string[];
  gender: GenderKind;
  slot: HorizontalSlot | null;
  adult?: boolean;
}

// 常见姓名用字。未覆盖的字依赖显式登记的英文别名。
const PINYIN = new Map(`
a:阿 ai:艾爱 an:岸安 ao:敖傲 bai:白柏 bao:包鲍宝 bei:贝蓓 bi:毕碧 bin:斌彬 bing:兵冰 cai:蔡才彩 cao:曹草 cen:岑 chang:常昌畅
chen:陈陳晨辰宸沉 cheng:程成诚承城呈澄 chi:迟池 chu:褚楚初 cui:崔翠 dai:戴代黛 dan:丹 dao:道 deng:邓鄧登 di:狄迪 dong:董冬东東 du:杜独
duan:段端 en:恩 fan:范樊凡帆 fang:方房芳 fei:飞飛菲非斐 feng:冯馮风風枫峰丰凤鳳封 fu:傅付符福甫馥 gang:刚剛钢鋼岗崗港 gao:高 ge:葛戈 gong:龚龔宫功 gou:苟 gu:顾顧古谷
guan:关關冠管 guang:光广廣 guo:郭国國果 han:韩韓涵含菡寒晗瀚翰 hang:航杭 hao:郝浩昊皓豪好灏 he:何贺賀禾赫和荷 heng:恒衡 hong:洪红紅鸿鴻宏弘虹 hou:侯厚 hu:胡虎 hua:华華花画 huan:欢歡环環焕 huang:黄黃煌
hui:惠慧辉輝晖徽卉绘 huo:霍火 ji:季纪紀姬吉继繼济 jia:贾賈佳嘉家珈 jian:简簡建健剑劍兼 jiang:江姜蒋蔣将 jiao:焦娇嬌姣 jie:杰傑婕洁潔捷 jin:金今瑾锦錦晋靳津 jing:景京菁婧静靜晶靖敬净
jiu:久玖 juan:娟鹃 jun:君俊军軍钧鈞骏峻珺 kai:凯凱恺楷 kang:康 ke:柯可珂克 kong:孔空 kuan:宽寬 kuo:阔闊 lan:蓝藍兰蘭岚嵐澜斓 lang:朗郎浪 lao:劳 lei:雷蕾磊
li:李黎厉厲利莉丽麗俐笠礼理历 lian:连蓮莲恋怜练 liang:梁亮良靓 liao:廖辽 lin:林琳霖麟 ling:凌灵靈玲铃鈴翎龄泠 liu:刘劉柳留六 long:龙龍隆 lou:娄婁
lu:陆陸卢盧路鲁魯露璐鹿 luan:栾欒 luo:罗羅骆駱洛 lv:吕呂律 ma:马馬麻 man:满曼漫蔓 mang:芒 mei:梅美玫媚 meng:孟梦夢萌猛 miao:苗妙 min:闵閔敏旻珉民 ming:明铭銘茗鸣鳴冥 mo:莫墨默茉陌
mu:穆慕牧沐木 nan:南楠男 ni:倪霓妮旎 nian:念 nie:聂聶 ning:宁寧凝柠 niu:牛 ou:欧歐 pan:潘盼 pang:庞龐 pei:裴佩沛培 peng:彭鹏鵬朋 piao:朴飘
qi:齐齊祁戚琪琦绮綺奇棋淇启啟其 qian:钱錢倩千芊谦茜 qiang:强強 qiao:乔喬巧桥翘 qin:秦覃琴芹沁勤 qing:卿青清晴庆慶倾擎 qiu:邱丘秋 quan:全泉 ran:冉然 ren:任仁
rong:戎容融蓉荣榮 rou:柔 ru:如茹儒汝 ruan:阮 rui:芮瑞睿蕊锐 ruo:若 sha:莎 shan:山珊姗姍善单單 shang:商尚 shao:邵韶少绍紹 shen:沈申慎 sheng:声聲生胜昇盛
shi:石施史师師时時诗詩世 shu:舒书書淑姝树数术 shuai:帅帥 shuang:双雙霜爽 shun:顺舜 shuo:硕碩 si:司斯丝絲思 song:宋松嵩 su:苏蘇素肃 sun:孙孫 tan:谭譚谈潭 tang:唐汤湯棠糖
tao:陶桃涛濤韬 teng:腾騰 tian:田天甜恬 ting:汀庭婷霆亭廷 tong:童佟桐彤瞳 tu:涂塗 wan:萬婉晚琬万宛 wang:王汪 wei:魏卫衛韦韋伟偉薇微维維炜巍唯威 wen:温溫文闻聞雯纹
weng:翁 wu:吴吳伍舞物武 xi:奚席习習希熙溪曦汐夕兮 xia:夏霞侠俠 xiang:项項向香湘翔祥想 xiao:萧蕭肖晓曉小筱潇瀟笑霄宵骁 xie:谢謝歇解 xin:辛新心欣馨昕芯信鑫忻
xing:邢星兴興杏 xiong:熊雄 xu:许許徐续旭栩绪煦叙 xuan:宣轩軒璇萱瑄玄炫旋 xue:薛雪学學 xun:勋 ya:雅 yan:严嚴颜顏阎閻燕晏闫閆言妍嫣彦彥艳艷岩炎研雁烟煙延焱嬿砚琰
yang:杨楊阳陽洋扬揚旸 yao:姚尧堯瑶瑤 ye:叶葉夜烨燁业業 yi:易伊依怡奕亦逸艺藝祎一以义義毅益忆憶意仪儀宜熠弈翼懿 yin:尹殷茵音荫印银銀 ying:应應英莺鶯盈莹瑩颖穎樱櫻映影萤熒 yong:永咏詠勇
you:尤游悠优優友佑右幽 yu:于余俞喻虞禹宇羽雨语語玉钰鈺瑜渝妤予毓育郁昱煜裕愉渔魚玙聿鱼御芋榆豫 yuan:袁元源媛缘緣远遠圆圓苑原沅 yue:岳月悦悅越跃乐樂玥粤 yun:云雲芸韵韻昀蕴蘊允筠
zan:赞贊 zeng:曾增 zhan:詹展湛 zhang:张張章彰 zhao:赵趙招昭照兆 zhe:哲 zhen:甄真珍贞貞蓁震 zheng:郑鄭正政铮錚筝 zhi:支知枝之智志致祉稚治植止芝芷
zhong:钟鐘终中忠仲 zhou:周州舟宙 zhu:朱祝诸諸竺竹珠筑貯 zhuang:庄莊壮 zhuo:卓琢灼 zi:子梓紫姿 zou:邹鄒 zu:祖 zuo:左佐
`.trim().split(/\s+/).flatMap(entry => {
  const [syllable, chars] = entry.split(':');
  return [...chars].map(char => [char, syllable] as const);
}));

const NON_NAMES = new Set(`
  a an and any as at be bo boy can chan day do don fan for girl go he her him his i in it ji jun
  lee le long man may men min my no of on or pan ren say she so song sun tan the them they to us
  wan we will woman wu yang you young sister brother mother father dad mom teacher friend partner
  observer viewer companion senior junior figure subject nobody someone another others left right
  center together solo male female unknown character person red white black blue sky rose dawn
`.trim().split(/\s+/));
const GENERIC_NAME = /^(?:(?:the|a|an|one|another|other|older|younger|tall|short|young|old) )*(?:girl|boy|woman|man|sister|brother|friend|classmate|teacher|mother|father|companion|partner|observer|viewer|subject|figure|character)(?: on the (?:left|right)| in the (?:center|background))?$/i;
const ENGLISH_NAME = /^[a-z]+(?:[- '][a-z]+)*$/i;
const NAME_SEPARATOR = /[- ]+/g;
const nameKey = (value: string) => value.toLowerCase().replace(NAME_SEPARATOR, '');

function spellings(name: string): string[] {
  const display = name.trim().replace(/\s+/g, ' ');
  if (/^\p{Script=Han}{2,4}$/u.test(display)) {
    const sounds = [...display].map(char => PINYIN.get(char));
    return sounds.every(Boolean) ? [sounds.join(' ')] : [];
  }
  if (!ENGLISH_NAME.test(display) || NON_NAMES.has(display.toLowerCase()) || GENERIC_NAME.test(display)
    || (!display.includes(' ') && !display.includes('-') && display.length < 3)) return [];
  return [display];
}

export function rewriteActorNames(text: string, actors: readonly ActorNameBinding[]): { text: string; count: number } {
  if (!text || !actors.length || /\p{Script=Han}/u.test(text)) return { text, count: 0 };
  const candidates = new Map<string, { names: Set<string>; ids: Set<string> }>();
  for (const actor of actors) {
    for (const name of [actor.canonical, ...actor.aliases].flatMap(spellings)) {
      const key = nameKey(name);
      const entry = candidates.get(key) ?? { names: new Set<string>(), ids: new Set<string>() };
      entry.names.add(name.toLowerCase());
      entry.ids.add(actor.id);
      candidates.set(key, entry);
    }
  }
  const alternatives = [...candidates.values()].flatMap(entry => [...entry.names])
    .sort((a, b) => b.length - a.length)
    .map(name => name.replace(/[- ]+/g, '[ -]*'));
  if (!alternatives.length) return { text, count: 0 };
  const matchName = new RegExp(`(?<![\\p{L}\\p{N}_])(?:${alternatives.join('|')})(?![\\p{L}\\p{N}_])`, 'giu');
  let count = 0;
  const rewritten = text.replace(matchName, (name: string, offset: number) => {
    const entry = candidates.get(nameKey(name));
    if (!entry || entry.ids.size !== 1) return name;
    const id = [...entry.ids][0];
    const actor = actors.find(item => item.id === id);
    if (!actor || actor.gender === 'other') return name;
    const peers = actors.filter(item => item.gender === actor.gender);
    const noun = actor.gender === 'girl' ? actor.adult ? 'woman' : 'girl' : actor.adult ? 'man' : 'boy';
    let role = 'the ' + noun;
    if (peers.length > 1) {
      const sides = new Set(peers.map(item => item.slot));
      if (peers.length === 2 && sides.has(-1) && sides.has(1)) role += actor.slot === -1 ? ' on the left' : ' on the right';
      else if (peers.length === 2) role = (actor.id === peers[0].id ? 'one ' : 'the other ') + noun;
      else return name;
    }
    count++;
    const prefix = text.slice(0, offset);
    return /(?:^|[.!?]\s*)["'“‘(]*$/.test(prefix.trimEnd()) ? role[0].toUpperCase() + role.slice(1) : role;
  });
  return { text: rewritten, count };
}
