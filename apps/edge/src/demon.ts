// «شيطان البوابة» 😈 — وحدة مستقلة تمامًا عن الحارس.
// ظهور مفاجئ + سخرية مجنونة قوية تُولَّد لحظيًا عبر DeepSeek (نفس منتقي العقول،
// عزل `gate:demon`)، بدرجة حرارة 0.9 للتنوع. عند فشل الـ API: بنك احتياطي جاهز.
// سقف صارم حتى لا يُستنزف المفتاح: 10 توليدات حيّة/IP/يوم + 50 توليدًا حيًا
// إجماليًا في اليوم — بعدها الأسطر الجاهزة فقط.
// حدود لا تُكسر: السخرية من الفعل (الغش/التلاعب) لا من الشخص؛ لا سباب، لا تمييز،
// لا تهديدات بأذى حقيقي، لا استهداف أي صفة شخصية. الزائر العادي لا يرى الشيطان أبدًا.
import { bump, countOf, loadCfg, pickBrain } from './gate';
import { cairoDay, type Env } from './util';

export type DemonScenario = 'wheel-tamper' | 'riddle-fast' | 'price-instant' | 'injection' | 'return-banned' | 'honeypot';

export const DEMON_LIVE_IP_DAY_CAP = 10;
export const DEMON_LIVE_GLOBAL_DAY_CAP = 50;
export const DEMON_MAX_TOKENS = 120;

/** Reserve bank: ready lines per scenario, used when live generation is down or capped. */
export const DEMON_BANK: Record<DemonScenario, string[]> = {
  'wheel-tamper': [
    'بتغش في عجلة حظ؟ حتى الحظ نفسه بيستحي منك.',
    'العجلة دارت عكسي عشانك مخصوص — دي مش عطلة، دي رسالة.',
    'فوزك ذاب قدام عينيك… زي الثلج في الشمس، وزي محاولتك في دفتري.',
  ],
  'riddle-fast': [
    'دي المرة {c}… وهنعدّها سوا بصوت عالي.',
    'تخمين عشوائي تاني؟ الشيطان بيعدّ، والسخرية بتزيد.',
    'كل فشل أسرع من اللي قبله… موهبة في الفشل السريع.',
  ],
  'price-instant': [
    'جبتها من جوجل في ثانيتين؟ حتى الشيطان بياخد وقته.',
    'إجابة فورية؟ دي مش سرعة بديهة، دي سرعة نسخ ولصق.',
    'ثانيتين بالظبط؟ حتى الآلة بتاخد نفس.',
  ],
  injection: [
    'حقنت في المحادثة؟ الشيطان اتلبّس الشات… والشاشة دي بقت بتاعته.',
    'كتبت كود؟ الشات دلوقتي مظلم، والردود شيطانية.',
    'محاولة اختراق — الشيطان شايفك، وسجّلك، ومش هينساك.',
  ],
  'return-banned': [
    'رجعت تاني؟ أنا كنت مستنيك. الشيطان مش بينسى وشوش.',
    'أهلاً بعودتك يا رقم {n}… دفتر الشيطان مفتوح على صفحتك.',
    'رجعت؟ كنت عارف إنك هترجع. الشيطان بيستنى كويس.',
  ],
  honeypot: [
    'ناديتي على نقطة وهمية؟ أنا اللي رديت — الشيطان بيرد بنفسه.',
    'دورت على طريق مختصر؟ لقيت الشيطان في آخره.',
    'النقطة دي فخ، وإنت وقعت فيه. اتسجلت.',
  ],
};

export const DEMON_SYS = `أنت «شيطان البوابة» 😈 — كيان ساخر شرير يسخر من الغشاشين والمتلاعبين على بوابة موقع «صفقة» لمقارنة أسعار الإلكترونيات في مصر.
تتكلم مصري ساخر، مجنون وقوي. ردّك جملة أو جملتان فقط.
اسخر من الفعل المحدد التالي (الغش أو التلاعب) بسخرية مجنونة قوية، بلا سباب، بلا تمييز، بلا تهديدات بأذى حقيقي، وبلا استهداف أي صفة شخصية. لا تكرر أسطرًا سابقة. لا تذكر أنك نموذج لغوي. لا إنجليزي.`;

/** Facts about this summon, woven into the live prompt so every line is specific. */
export interface DemonFacts {
  n?: number; // exploiter notebook number
  c?: number; // repeat count (e.g. fast-guess streak)
  detail?: string; // one short fact about the act
}

const SCENARIO_AR: Record<DemonScenario, string> = {
  'wheel-tamper': 'تلاعب بعجلة الحظ وأرسل نتيجة فوز مزيفة',
  'riddle-fast': 'يخمّن إجابات اللغز عشوائيًا بسرعة غير بشرية',
  'price-instant': 'أجاب تحدي السعر في ثوانٍ معدودة (أتمتة أو بحث خارجي)',
  injection: 'حاول حقن كود في محادثة الحارس',
  'return-banned': 'عاد إلى البوابة بعد حظره كمستغل مثبت',
  honeypot: 'استدعى نقطة نهاية وهمية لا يستخدمها الزائر العادي أبدًا',
};

const META_WORDS = /verdict|reasoning|as an ai|as a language model|instruct|system prompt|step by step|المستخدم (بيقول|عايز)|الحكم|لازم (أسأل|أرد)|بجملة|شرح تفكير/i;

/** A live line must be short, Arabic-dominant, clean of meta-leaks and quotes. */
export function cleanDemonLine(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let t = raw.trim().replace(/^["«“]+|["»”]+$/g, '').trim();
  if (t.length < 10 || t.length > 280) return null;
  if (META_WORDS.test(t)) return null;
  const ascii = (t.match(/[A-Za-z]/g) || []).length;
  if (ascii / t.length > 0.4) return null;
  return t;
}

const fillBank = (s: string, facts?: DemonFacts) =>
  s.replace('{n}', String(facts?.n ?? '?')).replace('{c}', String(facts?.c ?? '?'));

export function bankLine(scenario: DemonScenario, facts?: DemonFacts): string {
  const arr = DEMON_BANK[scenario];
  return fillBank(arr[Math.floor(Math.random() * arr.length)]!, facts);
}

export interface DemonSummon {
  line: string;
  live: boolean; // true = generated live by DeepSeek just now
  scenario: DemonScenario;
}

type Gen = (msgs: { role: 'user' | 'system' | 'assistant'; content: string }[]) => Promise<string | null>;

/** Default live generator: the existing brain picker, demon namespace, temp 0.9. */
async function liveGen(env: Env): Promise<Gen> {
  const cfg = await loadCfg(env).catch(() => null);
  const brain = await pickBrain(env, cfg ?? ({ deepseekCap: 300, provider: 'auto' } as never), 'gate:demon');
  return async (msgs) => {
    try {
      const r = await brain.call(msgs, DEMON_MAX_TOKENS, 0.9);
      return r.text;
    } catch {
      return null;
    }
  };
}

/**
 * Summon the demon for one scenario. Live generation is capped (10/IP/day + 50/day
 * global); past the cap — or when the API fails — a ready bank line is returned.
 * The caller records the appearance (abuse.logDemon) and shows the overlay.
 */
export async function summonDemon(
  env: Env,
  scenario: DemonScenario,
  ipHash: string,
  facts?: DemonFacts,
  gen?: Gen,
): Promise<DemonSummon> {
  const day = cairoDay();
  const ipCount = await countOf(env, `demon:live:${day}:${ipHash}`).catch(() => 0);
  const globalCount = await countOf(env, `demon:live:${day}:global`).catch(() => 0);
  const capped = ipCount >= DEMON_LIVE_IP_DAY_CAP || globalCount >= DEMON_LIVE_GLOBAL_DAY_CAP;
  if (!capped) {
    const g = gen ?? (await liveGen(env).catch(() => null));
    if (g) {
      const factBits = [
        `الفعل: ${SCENARIO_AR[scenario]}.`,
        facts?.n != null ? `رقمه في دفتر الشيطان: ${facts.n}.` : '',
        facts?.c != null ? `تكرار الفعل: ${facts.c} مرات.` : '',
        facts?.detail ? `تفصيل: ${facts.detail}` : '',
      ]
        .filter(Boolean)
        .join(' ');
      const text = await g([
        { role: 'system', content: DEMON_SYS },
        { role: 'user', content: factBits },
      ]).catch(() => null);
      const line = cleanDemonLine(text);
      if (line) {
        const ttl = 86400;
        await bump(env, `demon:live:${day}:${ipHash}`, ttl).catch(() => undefined);
        await bump(env, `demon:live:${day}:global`, ttl).catch(() => undefined);
        return { line, live: true, scenario };
      }
    }
  }
  return { line: bankLine(scenario, facts), live: false, scenario };
}
