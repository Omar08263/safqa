// «لغز الحارس» — 33 لغزًا منطقيًا مصريًا، لغز واحد في اليوم بتاريخ القاهرة.
// الإجابة تُفحص في الخادم بعد التطبيع (تشكيل/تطويل/ألف/تاء مربوطة/ياء) وقبول
// صيغ بديلة. اللغز اليومي حتمي: نفس التاريخ → نفس اللغز للجميع.
export interface Riddle {
  id: string;
  q: string;
  /** Canonical answer first; the rest are accepted alternatives. */
  answers: string[];
}

export const RIDDLES: Riddle[] = [
  { id: 'r01', q: 'إيه اللي كل ما تاخد منه يكبر؟', answers: ['الحفرة', 'حفرة'] },
  { id: 'r02', q: 'إيه اللي ليه أسنان ومش بيعض؟', answers: ['المشط', 'مشط'] },
  { id: 'r03', q: 'إيه اللي بيمشي من غير رجلين وبيدخل ودنك؟', answers: ['الصوت', 'صوت'] },
  { id: 'r04', q: 'إيه اللي ليه عين واحدة ومش بيشوف؟', answers: ['الإبرة', 'الابرة', 'إبرة'] },
  { id: 'r05', q: 'إيه اللي كل ما ينشف يبتل؟', answers: ['الفوطة', 'المنشفة', 'فوطة'] },
  { id: 'r06', q: 'إيه اللي بيتكلم كل اللغات من غير ما يتعلم؟', answers: ['الصدى', 'صدى'] },
  { id: 'r07', q: 'إيه اللي ليه رقبة من غير راس؟', answers: ['الزجاجة', 'القزازة', 'زجاجة'] },
  { id: 'r08', q: 'إيه اللي بيعدي من الإزاز من غير ما يكسره؟', answers: ['الضوء', 'النور', 'ضوء'] },
  { id: 'r09', q: 'إيه اللي كل ما زاد نقص؟', answers: ['العمر', 'عمر'] },
  { id: 'r10', q: 'إيه اللي ليه 4 رجلين ومش بيمشي؟', answers: ['الترابيزة', 'الطاولة', 'ترابيزة'] },
  { id: 'r11', q: 'إيه اللي بيجري ومش بيمشي، وعنده بُق ومش بيتكلم؟', answers: ['النهر', 'نهر'] },
  { id: 'r12', q: 'إيه اللي بتملكه إنت بس غيرك بيستعمله أكتر منك؟', answers: ['اسمك', 'اسمي', 'الاسم'] },
  { id: 'r13', q: 'إيه اللي بيطلع وينزل من غير ما يتحرك؟', answers: ['الدرج', 'السلم', 'درج'] },
  { id: 'r14', q: 'إيه اللي ليه أسنان ومش بياكل؟', answers: ['المنشار', 'منشار'] },
  { id: 'r15', q: 'إيه اللي بيمشي قدامك وإنت مش شايفه؟', answers: ['الهوا', 'الهواء', 'هوا'] },
  { id: 'r16', q: 'إيه اللي كل الناس بتسمع صوته ومحدش شافه؟', answers: ['الرعد', 'رعد'] },
  { id: 'r17', q: 'إيه اللي بيتولد كل يوم ويموت كل يوم؟', answers: ['النهار', 'نهار', 'اليوم'] },
  { id: 'r18', q: 'إيه اللي ليه جناحين ومش بيطير؟', answers: ['المروحة', 'مروحة'] },
  { id: 'r19', q: 'إيه اللي بياكل ومش بيشبع؟', answers: ['النار', 'نار'] },
  { id: 'r20', q: 'إيه اللي بيشرب ومش بيعطش؟', answers: ['الإسفنجة', 'الاسفنجة', 'إسفنجة'] },
  { id: 'r21', q: 'إيه اللي ليه قلب ومش حي؟', answers: ['الخرشوف', 'خرشوف'] },
  { id: 'r22', q: 'إيه اللي بيطلع من غير ما يتزرع؟', answers: ['الشعر', 'شعر'] },
  { id: 'r23', q: 'إيه اللي ليه لسان ومش بيتكلم؟', answers: ['الحذاء', 'الجزمة', 'حذاء'] },
  { id: 'r24', q: 'إيه اللي ليه عيون كتير ومش بيشوف؟', answers: ['البطاطس', 'بطاطس'] },
  { id: 'r25', q: 'إيه اللي بيمشي على راسه؟', answers: ['المسمار', 'مسمار'] },
  { id: 'r26', q: 'إيه اللي ليه بيت من غير باب؟', answers: ['البيضة', 'بيضة'] },
  { id: 'r27', q: 'إيه اللي لو قلت اسمه اختفى؟', answers: ['الصمت', 'صمت'] },
  { id: 'r28', q: 'إيه اللي كل ما تدي منه يكتر؟', answers: ['العلم', 'علم'] },
  { id: 'r29', q: 'إيه اللي فيه مدن من غير بيوت وأنهار من غير ميه؟', answers: ['الخريطة', 'الخريطة', 'خريطة'] },
  { id: 'r30', q: 'إيه اللي تقدر تشوفه بس مش تقدر تلمسه؟', answers: ['قوس قزح', 'قوس القزح', 'القوس'] },
  { id: 'r31', q: 'إيه اللي بيجي مرة في الدقيقة ومرتين في اللحظة ومش بيجي في الساعة؟', answers: ['حرف الميم', 'الميم', 'ميم'] },
  { id: 'r32', q: 'إيه اللي ليه ورق ومش شجرة؟', answers: ['الكتاب', 'كتاب'] },
  { id: 'r33', q: 'إيه اللي بيتحرك من غير ما حد يحركه؟', answers: ['الساعة', 'ساعة'] },
];

/** Arabic normalization for answer checking: diacritics/tatweel out, alef/teh/yeh unified. */
export function normalizeAnswer(s: string): string {
  return String(s ?? '')
    .replace(/[ً-ْٰـ]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/[^؀-ۿa-z0-9]/gi, '')
    .toLowerCase();
}

export function riddleMatches(r: Riddle, answer: string): boolean {
  const n = normalizeAnswer(answer);
  if (!n) return false;
  return r.answers.some((a) => normalizeAnswer(a) === n);
}

/** Deterministic daily riddle: same Cairo date → same riddle for everyone. */
export function riddleOfDay(dayStr: string): Riddle {
  const days = Math.floor(Date.parse(`${dayStr}T00:00:00Z`) / 86400_000);
  return RIDDLES[((days % RIDDLES.length) + RIDDLES.length) % RIDDLES.length]!;
}

export function riddleById(id: string): Riddle | undefined {
  return RIDDLES.find((r) => r.id === id);
}
