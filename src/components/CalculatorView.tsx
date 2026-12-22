import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  Palette,
  Settings,
  ChevronUp,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  Trash2,
  Atom,
  ArrowLeftRight,
  Database,
  History,
  X,
} from 'lucide-react';
import {
  AngleUnit,
  CalcVariables,
  evaluateMathExpression,
  formatMathResult,
  primeFactorizeString,
  toDMSString,
  toEngineeringNotation,
  toMixedFraction,
  toSimplifiedFraction,
} from '../utils/calculatorEngine';

interface CalcHistoryEntry {
  id: string;
  expr: string;
  result: string;
  angleUnit: AngleUnit;
}

const SCIENCE_CONSTANTS = [
  { symbol: 'c', name: 'سرعة الضوء', val: '3×10^8', desc: '3×10⁸ m/s' },
  { symbol: 'h', name: 'ثابت بلانك', val: '6.625×10^-34', desc: '6.625×10⁻³⁴ J·s' },
  { symbol: 'e⁻', name: 'شحنة الإلكترون', val: '1.6×10^-19', desc: '1.6×10⁻¹⁹ C' },
  { symbol: 'mₑ', name: 'كتلة الإلكترون', val: '9.1×10^-31', desc: '9.1×10⁻³¹ kg' },
  { symbol: 'μ₀', name: 'النفاذية المغناطيسية', val: '(4×π×10^-7)', desc: '4π×10⁻⁷' },
  { symbol: 'Nₐ', name: 'عدد أفوجادرو', val: '6.02×10^23', desc: '6.02×10²³ mol⁻¹' },
  { symbol: 'R', name: 'ثابت الغازات', val: '8.314', desc: '8.314 J/mol·K' },
  { symbol: 'g', name: 'الجاذبية الأرضية', val: '9.8', desc: '9.8 m/s²' },
];

const UNIT_CONVERSIONS = [
  { label: 'km/h → m/s', factor: '×1000÷3600' },
  { label: 'm/s → km/h', factor: '×3.6' },
  { label: '°C → K', factor: '+273.15' },
  { label: 'atm → Pa', factor: '×101325' },
  { label: 'eV → J', factor: '×1.6×10^-19' },
  { label: 'cm² → m²', factor: '×10^-4' },
];

type ModifierMode = 'NONE' | 'SHIFT' | 'ALPHA' | 'HYP' | 'STO';

export const CalculatorView: React.FC = () => {
  const [expression, setExpression] = useState<string>('');
  const [cursorPos, setCursorPos] = useState<number>(0);
  const [displayResult, setDisplayResult] = useState<string>('0');
  const [lastNumericResult, setLastNumericResult] = useState<number>(0);
  const [subNote, setSubNote] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [justEvaluated, setJustEvaluated] = useState<boolean>(false);

  const [angleUnit, setAngleUnit] = useState<AngleUnit>('DEG');
  const [modifier, setModifier] = useState<ModifierMode>('NONE');
  const [displayFormat, setDisplayFormat] = useState<'DECI' | 'FRAC' | 'DMS' | 'ENG'>('DECI');
  const [screenTheme, setScreenTheme] = useState<'mint' | 'classic' | 'night'>('mint');

  const [vars, setVars] = useState<CalcVariables>({
    ans: 0,
    preAns: 0,
    m: 0,
    a: 0,
    b: 0,
    c: 0,
    d: 0,
    e: Math.E,
    f: 0,
    x: 0,
    y: 0,
  });

  const [activeDrawer, setActiveDrawer] = useState<
    null | 'constants' | 'conv' | 'mode' | 'vars' | 'history'
  >(null);
  const [statusToast, setStatusToast] = useState<string | null>(null);

  const [history, setHistory] = useState<CalcHistoryEntry[]>(() => {
    try {
      const raw = localStorage.getItem('nahj_calces_history');
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });

  const calcBodyRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem('nahj_calces_history', JSON.stringify(history.slice(0, 35)));
    } catch {
      // ignore storage failure
    }
  }, [history]);

  const showToast = (msg: string) => {
    setStatusToast(msg);
    setTimeout(() => setStatusToast(null), 2000);
  };

  const insertAtCursor = useCallback(
    (token: string, isBinaryOp = false, cursorBackOffset = 0) => {
      setErrorMsg(null);
      setSubNote('');
      if (justEvaluated) {
        const nextExpr = isBinaryOp ? `Ans${token}` : token;
        setExpression(nextExpr);
        setCursorPos(Math.max(0, nextExpr.length - cursorBackOffset));
        setJustEvaluated(false);
      } else {
        setExpression((prev) => {
          const pos = Math.max(0, Math.min(cursorPos, prev.length));
          const updated = prev.slice(0, pos) + token + prev.slice(pos);
          setCursorPos(Math.max(0, pos + token.length - cursorBackOffset));
          return updated;
        });
      }
      setModifier('NONE');
    },
    [cursorPos, justEvaluated]
  );

  const handleStoreVariable = (varKey: keyof CalcVariables) => {
    const valToStore = lastNumericResult;
    setVars((prev) => ({ ...prev, [varKey]: valToStore }));
    showToast(`حُفظ ${formatMathResult(valToStore)} في ${String(varKey).toUpperCase()}`);
    setModifier('NONE');
  };

  const handleBackspace = useCallback(() => {
    setErrorMsg(null);
    setJustEvaluated(false);
    if (!expression || cursorPos <= 0) return;

    const before = expression.slice(0, cursorPos);
    const after = expression.slice(cursorPos);
    const compoundTokens = [
      'asinh(',
      'acosh(',
      'atanh(',
      'randint(',
      'logxy(',
      'nroot(',
      'PreAns',
      'asin(',
      'acos(',
      'atan(',
      'acot(',
      'sinh(',
      'cosh(',
      'tanh(',
      'floor(',
      'ceil(',
      'sqrt(',
      'cbrt(',
      'd/dx(',
      'Ran#',
      'sin(',
      'cos(',
      'tan(',
      'cot(',
      'log(',
      'ln(',
      'gcd(',
      'lcm(',
      'npr(',
      'ncr(',
      'pol(',
      'rec(',
      'mod(',
      'abs(',
      'exp(',
      '10^(',
      'Ans',
      '×10^',
      '⁻¹',
      '√(',
      '∛(',
      '∫(',
    ];

    for (const tok of compoundTokens) {
      if (before.endsWith(tok)) {
        const next = before.slice(0, -tok.length) + after;
        setExpression(next);
        setCursorPos(before.length - tok.length);
        return;
      }
    }
    const next = before.slice(0, -1) + after;
    setExpression(next);
    setCursorPos(cursorPos - 1);
  }, [expression, cursorPos]);

  const handleClearAll = useCallback(() => {
    setExpression('');
    setCursorPos(0);
    setDisplayResult('0');
    setSubNote('');
    setErrorMsg(null);
    setJustEvaluated(false);
    setModifier('NONE');
  }, []);

  const handleEvaluate = useCallback(() => {
    const target = expression.trim();
    if (!target) return;

    const outcome = evaluateMathExpression(target, {
      angleUnit,
      ans: vars.ans,
      vars,
    });

    if (outcome.ok === false) {
      setErrorMsg(outcome.error);
      setDisplayResult('Error');
      return;
    }

    setErrorMsg(null);
    setLastNumericResult(outcome.value);
    setDisplayFormat('DECI');
    setDisplayResult(outcome.formatted);
    setSubNote(outcome.note || '');
    setJustEvaluated(true);
    setVars((prev) => ({
      ...prev,
      preAns: prev.ans,
      ans: outcome.value,
    }));

    setHistory((prev) => [
      {
        id: `h-${Date.now()}`,
        expr: target,
        result: outcome.formatted,
        angleUnit,
      },
      ...prev.slice(0, 34),
    ]);
    setModifier('NONE');
  }, [expression, angleUnit, vars]);

  const handleToggleSD = () => {
    if (modifier === 'SHIFT') {
      const mixed = toMixedFraction(lastNumericResult);
      if (mixed) {
        setDisplayFormat('FRAC');
        setDisplayResult(mixed);
        showToast('كسر مختلط (a b/c)');
      } else {
        showToast('العدد صحيح أو لا يقبل التبسيط');
      }
      setModifier('NONE');
      return;
    }
    if (displayFormat === 'FRAC') {
      setDisplayFormat('DECI');
      setDisplayResult(formatMathResult(lastNumericResult));
    } else {
      const frac = toSimplifiedFraction(lastNumericResult);
      if (frac) {
        setDisplayFormat('FRAC');
        setDisplayResult(frac);
      } else {
        showToast('لا يوجد كسر بسيط لهذا الرقم');
      }
    }
  };

  const handlePrimeFactorize = () => {
    const factStr = primeFactorizeString(lastNumericResult);
    if (factStr) {
      setSubNote(`FACT: ${factStr}`);
      showToast('تم التحليل للعوامل الأولية');
    } else {
      showToast('أدخل عدداً صحيحاً > 1');
    }
    setModifier('NONE');
  };

  const handleDMS = () => {
    setDisplayFormat('DMS');
    setDisplayResult(toDMSString(lastNumericResult));
    setModifier('NONE');
  };

  const handleENG = () => {
    setDisplayFormat('ENG');
    setDisplayResult(toEngineeringNotation(lastNumericResult));
    setModifier('NONE');
  };

  const handleCopyLCD = () => {
    const content = expression ? `${expression} = ${displayResult}` : displayResult;
    if (navigator.clipboard?.writeText) {
      navigator.clipboard
        .writeText(content)
        .then(() => showToast('تم النسخ'))
        .catch(() => showToast('تعذر النسخ'));
    }
  };

  const handlePasteExpr = async () => {
    try {
      const clip = await navigator.clipboard.readText();
      if (clip && clip.trim()) {
        insertAtCursor(clip.trim().slice(0, 60));
        showToast('تم اللصق');
      }
    } catch {
      showToast('اسمح باللصق من المتصفح');
    }
  };

  // Physical Keyboard Support
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;

      if (/^[0-9.]$/.test(e.key)) {
        e.preventDefault();
        insertAtCursor(e.key);
      } else if (e.key === '+') {
        e.preventDefault();
        insertAtCursor('+', true);
      } else if (e.key === '-') {
        e.preventDefault();
        insertAtCursor('−', true);
      } else if (e.key === '*') {
        e.preventDefault();
        insertAtCursor('×', true);
      } else if (e.key === '/') {
        e.preventDefault();
        insertAtCursor('÷', true);
      } else if (e.key === '^') {
        e.preventDefault();
        insertAtCursor('^', true);
      } else if (e.key === '(' || e.key === ')' || e.key === ',') {
        e.preventDefault();
        insertAtCursor(e.key);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setCursorPos((p) => Math.max(0, p - 1));
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        setCursorPos((p) => Math.min(expression.length, p + 1));
      } else if (e.key === 'Enter' || e.key === '=') {
        e.preventDefault();
        handleEvaluate();
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        handleBackspace();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        handleClearAll();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [expression.length, insertAtCursor, handleEvaluate, handleBackspace, handleClearAll]);

  const lcdBgClass =
    screenTheme === 'mint'
      ? 'bg-[#DCE6E2] text-[#0E1614]'
      : screenTheme === 'classic'
        ? 'bg-[#C7D4BE] text-[#111912]'
        : 'bg-[#12161A] text-[#E6F1ED]';

  // Standard Scientific Key (Casio ClassWiz style: Yellow SHIFT left, Violet ALPHA right)
  const SciKey: React.FC<{
    main: React.ReactNode;
    shiftLbl?: React.ReactNode;
    alphaLbl?: React.ReactNode;
    onPress: () => void;
    btnClass?: string;
    title?: string;
  }> = ({ main, shiftLbl, alphaLbl, onPress, btnClass = '', title }) => (
    <div className="flex flex-col items-stretch">
      <div className="flex items-center justify-between gap-0.5 px-1 h-4 text-[9px] sm:text-[10px] font-bold leading-none select-none font-['STIX_Two_Text',Georgia,serif]">
        <span className="text-[#F5C531] truncate">{shiftLbl || ''}</span>
        <span className="text-[#A896FF] truncate">{alphaLbl || ''}</span>
      </div>
      <button
        type="button"
        title={title}
        onClick={onPress}
        className={`h-9 sm:h-10 rounded-lg bg-[#2B2B33] hover:bg-[#3A3A44] active:scale-[0.97] text-white border border-white/10 font-semibold text-xs sm:text-[13px] flex items-center justify-center shadow-[0_2px_0_rgba(0,0,0,0.55)] transition-all cursor-pointer ${btnClass}`}
      >
        {main}
      </button>
    </div>
  );

  // Standard Numpad & Operator Key (Casio ClassWiz clean contrast)
  const NumKey: React.FC<{
    main: React.ReactNode;
    shiftLbl?: React.ReactNode;
    alphaLbl?: React.ReactNode;
    onPress: () => void;
    variant?: 'digit' | 'op' | 'action' | 'equals';
    title?: string;
  }> = ({ main, shiftLbl, alphaLbl, onPress, variant = 'digit', title }) => {
    const styleClass =
      variant === 'action'
        ? 'bg-[#E58A3C] hover:bg-[#F19A4E] text-[#14100C] font-black border-[#F5B073]/60 text-sm sm:text-base'
        : variant === 'equals'
          ? 'bg-[#D4AF37] hover:bg-[#E2BF4E] text-[#0A0A0D] font-black border-[#F6E2A6]/60 text-xl sm:text-2xl'
          : variant === 'op'
            ? 'bg-[#3C3B45] hover:bg-[#4B4956] text-[#F6E2A6] font-bold border-white/12 text-lg sm:text-xl'
            : 'bg-[#F2F2F5] hover:bg-white text-[#141418] font-bold border-zinc-300 text-lg sm:text-xl';

    return (
      <div className="flex flex-col items-stretch">
        <div className="flex items-center justify-between gap-0.5 px-1 h-4 text-[9px] sm:text-[10px] font-bold leading-none select-none font-['STIX_Two_Text',Georgia,serif]">
          <span className="text-[#F5C531] truncate">{shiftLbl || ''}</span>
          <span className="text-[#A896FF] truncate">{alphaLbl || ''}</span>
        </div>
        <button
          type="button"
          title={title}
          onClick={onPress}
          className={`h-11 sm:h-12 rounded-xl border active:scale-[0.97] flex items-center justify-center shadow-[0_2px_0_rgba(0,0,0,0.45)] transition-all cursor-pointer tabular-nums ${styleClass}`}
        >
          {main}
        </button>
      </div>
    );
  };

  return (
    <div className="space-y-5 font-['Cairo',sans-serif]">
      {/* Minimal Clean Header */}
      <header className="bg-white dark:bg-[#19191F] border border-zinc-200 dark:border-[#D4AF37]/25 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-base sm:text-lg font-black text-zinc-950 dark:text-[#F6E2A6]">
            الآلة الحاسبة العلمية
          </h1>
          <p className="text-xs text-zinc-500 dark:text-[#B5AA92]">
            ترتيب ورموز قياسية مطابقة للآلات العالمية (fx-991EX)
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs font-bold">
          <button
            type="button"
            onClick={() => setActiveDrawer((d) => (d === 'constants' ? null : 'constants'))}
            className="px-3 py-1.5 rounded-xl bg-zinc-100 dark:bg-[#0D0D10] border border-zinc-200 dark:border-[#D4AF37]/30 text-[#9A7218] dark:text-[#F3DFA2] flex items-center gap-1.5 cursor-pointer"
          >
            <Atom className="w-3.5 h-3.5" />
            <span>الثوابت</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveDrawer((d) => (d === 'conv' ? null : 'conv'))}
            className="px-3 py-1.5 rounded-xl bg-zinc-100 dark:bg-[#0D0D10] border border-zinc-200 dark:border-[#D4AF37]/30 text-[#9A7218] dark:text-[#F3DFA2] flex items-center gap-1.5 cursor-pointer"
          >
            <ArrowLeftRight className="w-3.5 h-3.5" />
            <span>التحويلات</span>
          </button>
        </div>
      </header>

      {/* Main Calculator + History Panel */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Authentic ClassWiz-Style Scientific Calculator Body */}
        <section
          ref={calcBodyRef}
          dir="ltr"
          className="lg:col-span-7 max-w-[460px] w-full mx-auto bg-gradient-to-b from-[#1A1A20] via-[#131318] to-[#0E0E12] border-2 border-[#D4AF37]/40 rounded-[28px] p-3.5 sm:p-4 shadow-2xl select-none"
        >
          {/* Classic Model Badge & Solar Strip */}
          <div className="flex items-center justify-between px-1 pb-2">
            <div>
              <span className="text-[11px] font-black tracking-[0.2em] text-zinc-200">
                NAHJ
              </span>
              <span className="ml-1.5 text-[10px] font-mono italic text-[#D4AF37]">
                fx-991EX
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              {statusToast && (
                <span className="text-[10px] font-['Cairo',sans-serif] font-bold text-[#F5C531]">
                  {statusToast}
                </span>
              )}
              <div
                aria-hidden="true"
                className="w-16 h-4 rounded bg-gradient-to-r from-[#26201D] via-[#3A302B] to-[#26201D] border border-white/10 grid grid-cols-4 divide-x divide-black/50"
              >
                <span />
                <span />
                <span />
                <span />
              </div>
            </div>
          </div>

          {/* LCD Display */}
          <div
            className={`${lcdBgClass} rounded-xl p-3 min-h-[126px] flex flex-col justify-between shadow-inner border border-black/50 mb-2.5`}
          >
            {/* Status Row */}
            <div className="flex items-center justify-between text-[10px] font-mono font-bold tracking-wider opacity-80 border-b border-black/15 pb-1">
              <div className="flex items-center gap-2">
                <span
                  className={
                    modifier === 'SHIFT'
                      ? 'px-1 rounded bg-[#141418] text-[#F5C531]'
                      : 'opacity-25'
                  }
                >
                  S
                </span>
                <span
                  className={
                    modifier === 'ALPHA'
                      ? 'px-1 rounded bg-[#141418] text-[#A896FF]'
                      : 'opacity-25'
                  }
                >
                  A
                </span>
                <span
                  className={
                    modifier === 'STO'
                      ? 'px-1 rounded bg-[#141418] text-[#F5C531]'
                      : 'opacity-25'
                  }
                >
                  STO
                </span>
                <span
                  className={
                    modifier === 'HYP'
                      ? 'px-1 rounded bg-[#141418] text-[#F5C531]'
                      : 'opacity-25'
                  }
                >
                  HYP
                </span>
                <span className="px-1 rounded bg-black/10">{angleUnit}</span>
                <span>{displayFormat}</span>
              </div>
              <span className="text-[9px]">Math▲</span>
            </div>

            {/* Expression Input Line */}
            <div className="py-1.5 font-mono text-base sm:text-lg font-bold tracking-wide overflow-x-auto whitespace-nowrap">
              {expression ? (
                <>
                  <span>{expression.slice(0, cursorPos)}</span>
                  <span className="inline-block w-[2px] h-5 bg-current align-middle animate-pulse" />
                  <span>{expression.slice(cursorPos)}</span>
                </>
              ) : (
                <span className="inline-block w-[2px] h-5 bg-current align-middle animate-pulse" />
              )}
            </div>

            {/* Result Line */}
            <div className="flex items-end justify-between gap-2 pt-1">
              <span className="text-[11px] font-['Cairo',sans-serif] font-bold truncate">
                {errorMsg ? (
                  <span className="text-red-700">{errorMsg}</span>
                ) : (
                  <span className="opacity-75">{subNote}</span>
                )}
              </span>
              <span className="font-mono text-2xl sm:text-3xl font-black tracking-tight tabular-nums text-right truncate">
                {displayResult}
              </span>
            </div>
          </div>

          {/* Clean Compact Utility Strip */}
          <div className="flex items-center justify-between gap-1.5 mb-2 px-0.5">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setActiveDrawer((d) => (d === 'vars' ? null : 'vars'))}
                title="الذاكرة والمتغيرات"
                className="h-7 px-2 rounded-lg bg-[#26262E] hover:bg-[#34343E] text-zinc-200 text-[10px] font-bold flex items-center gap-1 cursor-pointer"
              >
                <Database className="w-3 h-3 text-[#A896FF]" />
                <span>VAR</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveDrawer((d) => (d === 'mode' ? null : 'mode'))}
                title="إعدادات الآلة"
                className="h-7 px-2 rounded-lg bg-[#26262E] hover:bg-[#34343E] text-zinc-200 flex items-center justify-center cursor-pointer"
              >
                <Settings className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() =>
                  setScreenTheme((t) => (t === 'mint' ? 'classic' : t === 'classic' ? 'night' : 'mint'))
                }
                title="لون الشاشة"
                className="h-7 px-2 rounded-lg bg-[#26262E] hover:bg-[#34343E] text-zinc-200 flex items-center justify-center cursor-pointer"
              >
                <Palette className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={handleCopyLCD}
                title="نسخ النتيجة"
                className="h-7 px-2 rounded-lg bg-[#26262E] hover:bg-[#34343E] text-zinc-200 flex items-center justify-center cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" />
              </button>
            </div>
            <button
              type="button"
              onClick={() =>
                setAngleUnit((u) => (u === 'DEG' ? 'RAD' : u === 'RAD' ? 'GRAD' : 'DEG'))
              }
              title="تبديل نظام الزاوية"
              className="h-7 px-2.5 rounded-lg bg-[#26262E] hover:bg-[#34343E] text-[#F6E2A6] font-mono font-black text-[10px] cursor-pointer"
            >
              {angleUnit}
            </button>
          </div>

          {/* Inline Drawer for Constants / Conversions / Vars / Mode */}
          {activeDrawer && activeDrawer !== 'history' && (
            <div
              dir="rtl"
              className="mb-2.5 p-2.5 rounded-xl bg-[#1F1E26] border border-[#D4AF37]/40 text-white space-y-2"
            >
              <div className="flex items-center justify-between text-[11px] font-black text-[#F5C531]">
                <span>
                  {activeDrawer === 'constants'
                    ? 'الثوابت العلمية (CONST)'
                    : activeDrawer === 'conv'
                      ? 'تحويل الوحدات (CONV)'
                      : activeDrawer === 'mode'
                        ? 'نظام الزوايا (SETUP)'
                        : 'المتغيرات المحفوظة (A-F, X, Y, M)'}
                </span>
                <button
                  type="button"
                  onClick={() => setActiveDrawer(null)}
                  className="text-zinc-400 hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {activeDrawer === 'constants' && (
                <div className="grid grid-cols-2 gap-1.5" dir="ltr">
                  {SCIENCE_CONSTANTS.map((c) => (
                    <button
                      key={c.symbol}
                      type="button"
                      onClick={() => {
                        insertAtCursor(c.val);
                        setActiveDrawer(null);
                      }}
                      className="p-1.5 rounded-lg bg-[#2E2C38] hover:bg-[#3C3A48] text-left text-[10px] cursor-pointer"
                    >
                      <span className="font-mono font-black text-[#F5C531]">{c.symbol}</span>{' '}
                      <span className="text-zinc-300">{c.desc}</span>
                    </button>
                  ))}
                </div>
              )}

              {activeDrawer === 'conv' && (
                <div className="grid grid-cols-2 gap-1.5" dir="ltr">
                  {UNIT_CONVERSIONS.map((u) => (
                    <button
                      key={u.label}
                      type="button"
                      onClick={() => {
                        insertAtCursor(u.factor, true);
                        setActiveDrawer(null);
                      }}
                      className="p-1.5 rounded-lg bg-[#2E2C38] hover:bg-[#3C3A48] text-left font-mono text-[10px] cursor-pointer"
                    >
                      {u.label}
                    </button>
                  ))}
                </div>
              )}

              {activeDrawer === 'mode' && (
                <div className="grid grid-cols-3 gap-1.5 text-[11px] font-bold">
                  {(['DEG', 'RAD', 'GRAD'] as AngleUnit[]).map((u) => (
                    <button
                      key={u}
                      type="button"
                      onClick={() => {
                        setAngleUnit(u);
                        setActiveDrawer(null);
                      }}
                      className={`py-1.5 rounded-lg cursor-pointer ${
                        angleUnit === u ? 'bg-[#D4AF37] text-[#09090B]' : 'bg-[#2E2C38]'
                      }`}
                    >
                      {u}
                    </button>
                  ))}
                </div>
              )}

              {activeDrawer === 'vars' && (
                <div className="grid grid-cols-3 gap-1.5 font-mono text-[10px]" dir="ltr">
                  {(['a', 'b', 'c', 'd', 'e', 'f', 'x', 'y', 'm'] as Array<keyof CalcVariables>).map(
                    (k) => (
                      <button
                        key={k}
                        type="button"
                        onClick={() => {
                          insertAtCursor(String(k));
                          setActiveDrawer(null);
                        }}
                        className="p-1.5 rounded-lg bg-[#2E2C38] hover:bg-[#3C3A48] cursor-pointer flex justify-between px-2"
                      >
                        <span className="text-[#A896FF] font-black">{String(k).toUpperCase()}</span>
                        <span>{formatMathResult(Number(vars[k].toPrecision(4)))}</span>
                      </button>
                    )
                  )}
                </div>
              )}
            </div>
          )}

          {/* Top Control Section (Casio fx-991EX standard: SHIFT / ALPHA | Replay D-Pad | MENU / ON) */}
          <div className="grid grid-cols-6 gap-1.5 mb-2 items-center">
            <div className="col-span-2 grid grid-cols-2 gap-1.5">
              <div className="flex flex-col items-stretch">
                <div className="h-3" />
                <button
                  type="button"
                  onClick={() => setModifier((m) => (m === 'SHIFT' ? 'NONE' : 'SHIFT'))}
                  className={`h-9 rounded-full font-black text-[10px] tracking-wide shadow-[0_2px_0_rgba(0,0,0,0.5)] cursor-pointer transition-all ${
                    modifier === 'SHIFT'
                      ? 'bg-[#FFE066] text-[#09090B] ring-2 ring-white'
                      : 'bg-[#F5C531] hover:bg-[#FFD24D] text-[#09090B]'
                  }`}
                >
                  SHIFT
                </button>
              </div>

              <div className="flex flex-col items-stretch">
                <div className="h-3" />
                <button
                  type="button"
                  onClick={() => setModifier((m) => (m === 'ALPHA' ? 'NONE' : 'ALPHA'))}
                  className={`h-9 rounded-full font-black text-[10px] tracking-wide shadow-[0_2px_0_rgba(0,0,0,0.5)] cursor-pointer transition-all ${
                    modifier === 'ALPHA'
                      ? 'bg-[#B5A4FF] text-[#09090B] ring-2 ring-white'
                      : 'bg-[#8C78E6] hover:bg-[#9E8CF0] text-white'
                  }`}
                >
                  ALPHA
                </button>
              </div>

              <SciKey
                shiftLbl="OPTN"
                main="CALC"
                title="تنفيذ الحساب الحالي"
                onPress={() => {
                  if (modifier === 'SHIFT') {
                    setActiveDrawer((d) => (d === 'constants' ? null : 'constants'));
                    setModifier('NONE');
                  } else {
                    handleEvaluate();
                  }
                }}
              />
              <SciKey
                shiftLbl="d/dx"
                alphaLbl=","
                main={<span className="font-serif text-sm">∫dx</span>}
                title="تكامل محدد ∫(expr,a,b) أو تفاضل d/dx(expr,x)"
                onPress={() => {
                  if (modifier === 'SHIFT') insertAtCursor('d/dx(,0)', false, 3);
                  else if (modifier === 'ALPHA') insertAtCursor(',');
                  else insertAtCursor('∫(,0,1)', false, 5);
                }}
              />
            </div>

            {/* Center Replay 4-Way D-Pad */}
            <div className="col-span-2 flex items-center justify-center">
              <div className="w-[96px] h-[82px] rounded-full bg-gradient-to-b from-[#45454F] to-[#2F2F38] border border-white/15 shadow-inner relative flex items-center justify-center">
                <button
                  type="button"
                  onClick={() => {
                    if (history.length > 0) {
                      setExpression(history[0].expr);
                      setCursorPos(history[0].expr.length);
                    }
                  }}
                  title="استعادة آخر عملية"
                  className="absolute top-1 left-1/2 -translate-x-1/2 p-1 text-zinc-200 hover:text-[#F5C531] cursor-pointer"
                >
                  <ChevronUp className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setActiveDrawer((d) => (d === 'history' ? null : 'history'))}
                  title="عرض السجل"
                  className="absolute bottom-1 left-1/2 -translate-x-1/2 p-1 text-zinc-200 hover:text-[#F5C531] cursor-pointer"
                >
                  <ChevronDown className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setCursorPos((p) => Math.max(0, p - 1))}
                  title="تحريك المؤشر لليسار"
                  className="absolute left-1.5 top-1/2 -translate-y-1/2 p-1 text-zinc-200 hover:text-[#F5C531] cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setCursorPos((p) => Math.min(expression.length, p + 1))}
                  title="تحريك المؤشر لليمين"
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1 text-zinc-200 hover:text-[#F5C531] cursor-pointer"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
                <span className="w-4 h-4 rounded-full bg-[#17171C] border border-white/10" />
              </div>
            </div>

            <div className="col-span-2 grid grid-cols-2 gap-1.5">
              <div className="flex flex-col items-stretch">
                <div className="h-3 text-[8px] font-bold text-[#F5C531] text-center leading-none">
                  SETUP
                </div>
                <button
                  type="button"
                  onClick={() => setActiveDrawer((d) => (d === 'mode' ? null : 'mode'))}
                  className="h-9 rounded-full bg-[#2E2E36] hover:bg-[#3E3E48] text-white border border-white/10 font-bold text-[10px] shadow-[0_2px_0_rgba(0,0,0,0.5)] cursor-pointer"
                >
                  MENU
                </button>
              </div>
              <div className="flex flex-col items-stretch">
                <div className="h-3" />
                <button
                  type="button"
                  onClick={handleClearAll}
                  className="h-9 rounded-full bg-[#2E2E36] hover:bg-[#3E3E48] text-[#F5C531] border border-white/10 font-black text-[10px] shadow-[0_2px_0_rgba(0,0,0,0.5)] cursor-pointer"
                >
                  ON
                </button>
              </div>

              <SciKey
                shiftLbl={<span className="italic">x!</span>}
                main={
                  <span className="font-serif italic">
                    x<sup className="not-italic text-[9px]">−1</sup>
                  </span>
                }
                title="معكوس العدد / المضروب (SHIFT)"
                onPress={() => {
                  if (modifier === 'SHIFT') insertAtCursor('!', true);
                  else insertAtCursor('⁻¹', true);
                }}
              />
              <SciKey
                shiftLbl={
                  <span>
                    10<sup className="text-[7px]">x</sup>
                  </span>
                }
                main={
                  <span className="text-[11px] font-serif">
                    log<sub className="italic text-[9px]">a</sub>
                    <span className="italic">b</span>
                  </span>
                }
                title="لوغاريتم لأي أساس logxy(a,b)"
                onPress={() => {
                  if (modifier === 'SHIFT') insertAtCursor('10^(');
                  else insertAtCursor('logxy(,)', false, 2);
                }}
              />
            </div>
          </div>

          {/* 4×6 Standard Scientific Function Pad (Exact fx-991EX Order) */}
          <div className="grid grid-cols-6 gap-1.5 mb-3">
            {/* Sci Row 1: Fraction, √, x², xʸ, log, ln */}
            <SciKey
              shiftLbl="d/c"
              alphaLbl="mod"
              main={
                <span className="flex flex-col items-center leading-none">
                  <span className="w-2.5 h-1.5 border border-white rounded-[1px]" />
                  <span className="w-3.5 h-[1px] bg-white my-[1.5px]" />
                  <span className="w-2.5 h-1.5 bg-white rounded-[1px]" />
                </span>
              }
              title="كسر (÷) أو باقي القسمة (ALPHA)"
              onPress={() => {
                if (modifier === 'SHIFT') handleToggleSD();
                else if (modifier === 'ALPHA') insertAtCursor('mod(,)', false, 2);
                else insertAtCursor('÷', true);
              }}
            />
            <SciKey
              shiftLbl={
                <span>
                  <sup className="text-[7px]">3</sup>√x
                </span>
              }
              main={<span className="font-serif text-sm">√x</span>}
              title="الجذر التربيعي / التكعيبي (SHIFT)"
              onPress={() => {
                if (modifier === 'SHIFT') insertAtCursor('∛(');
                else insertAtCursor('√(');
              }}
            />
            <SciKey
              shiftLbl={
                <span className="italic">
                  x<sup className="not-italic text-[8px]">3</sup>
                </span>
              }
              main={
                <span className="font-serif italic">
                  x<sup className="not-italic text-[9px]">2</sup>
                </span>
              }
              title="تربيع / تكعيب (SHIFT)"
              onPress={() => {
                if (modifier === 'SHIFT') insertAtCursor('³', true);
                else insertAtCursor('²', true);
              }}
            />
            <SciKey
              shiftLbl={
                <span>
                  <sup className="italic text-[7px]">x</sup>√y
                </span>
              }
              main={
                <span className="font-serif italic">
                  x<sup className="text-[9px]">y</sup>
                </span>
              }
              title="أس / الجذر النوني (SHIFT)"
              onPress={() => {
                if (modifier === 'SHIFT') insertAtCursor('nroot(,)', false, 2);
                else insertAtCursor('^', true);
              }}
            />
            <SciKey
              shiftLbl={
                <span>
                  10<sup className="text-[7px]">x</sup>
                </span>
              }
              main="log"
              title="لوغاريتم عشري log"
              onPress={() => {
                if (modifier === 'SHIFT') insertAtCursor('10^(');
                else insertAtCursor('log(');
              }}
            />
            <SciKey
              shiftLbl={
                <span className="italic">
                  e<sup className="text-[7px]">x</sup>
                </span>
              }
              alphaLbl="e"
              main="ln"
              title="لوغاريتم طبيعي ln"
              onPress={() => {
                if (modifier === 'SHIFT') insertAtCursor('exp(');
                else if (modifier === 'ALPHA') insertAtCursor('e');
                else insertAtCursor('ln(');
              }}
            />

            {/* Sci Row 2: (-), °′″, |x|, sin, cos, tan */}
            <SciKey
              alphaLbl="A"
              main="(−)"
              title="إشارة السالب / المتغير A"
              onPress={() => {
                if (modifier === 'STO') handleStoreVariable('a');
                else if (modifier === 'ALPHA') insertAtCursor('a');
                else insertAtCursor('−');
              }}
            />
            <SciKey
              shiftLbl="FACT"
              alphaLbl="B"
              main="°′″"
              title="درجات ودقائق وثوانٍ / تحليل أولي (SHIFT)"
              onPress={() => {
                if (modifier === 'STO') handleStoreVariable('b');
                else if (modifier === 'ALPHA') insertAtCursor('b');
                else if (modifier === 'SHIFT') handlePrimeFactorize();
                else handleDMS();
              }}
            />
            <SciKey
              shiftLbl="Abs"
              alphaLbl="C"
              main={modifier === 'HYP' ? <span className="text-[#F5C531]">hyp●</span> : 'hyp'}
              title="الدوال الزائدية / القيمة المطلقة (SHIFT)"
              onPress={() => {
                if (modifier === 'STO') handleStoreVariable('c');
                else if (modifier === 'ALPHA') insertAtCursor('c');
                else if (modifier === 'SHIFT') insertAtCursor('abs(');
                else setModifier((m) => (m === 'HYP' ? 'NONE' : 'HYP'));
              }}
            />
            <SciKey
              shiftLbl={
                <span>
                  sin<sup className="text-[7px]">−1</sup>
                </span>
              }
              alphaLbl="D"
              main="sin"
              onPress={() => {
                if (modifier === 'STO') handleStoreVariable('d');
                else if (modifier === 'ALPHA') insertAtCursor('d');
                else if (modifier === 'SHIFT') insertAtCursor('asin(');
                else if (modifier === 'HYP') insertAtCursor('sinh(');
                else insertAtCursor('sin(');
              }}
            />
            <SciKey
              shiftLbl={
                <span>
                  cos<sup className="text-[7px]">−1</sup>
                </span>
              }
              alphaLbl="E"
              main="cos"
              onPress={() => {
                if (modifier === 'STO') handleStoreVariable('e');
                else if (modifier === 'ALPHA') insertAtCursor('e');
                else if (modifier === 'SHIFT') insertAtCursor('acos(');
                else if (modifier === 'HYP') insertAtCursor('cosh(');
                else insertAtCursor('cos(');
              }}
            />
            <SciKey
              shiftLbl={
                <span>
                  tan<sup className="text-[7px]">−1</sup>
                </span>
              }
              alphaLbl="F"
              main="tan"
              onPress={() => {
                if (modifier === 'STO') handleStoreVariable('f');
                else if (modifier === 'ALPHA') insertAtCursor('f');
                else if (modifier === 'SHIFT') insertAtCursor('atan(');
                else if (modifier === 'HYP') insertAtCursor('tanh(');
                else insertAtCursor('tan(');
              }}
            />

            {/* Sci Row 3: STO/RCL, ENG, (, ), S⇔D, M+ */}
            <SciKey
              shiftLbl="RCL"
              alphaLbl="CLR"
              main="STO"
              title="حفظ في متغير / استدعاء (SHIFT)"
              onPress={() => {
                if (modifier === 'SHIFT') {
                  setActiveDrawer('vars');
                  setModifier('NONE');
                } else if (modifier === 'ALPHA') {
                  setVars((prev) => ({
                    ...prev,
                    a: 0,
                    b: 0,
                    c: 0,
                    d: 0,
                    f: 0,
                    x: 0,
                    y: 0,
                    m: 0,
                  }));
                  showToast('تم تصفير المتغيرات');
                  setModifier('NONE');
                } else {
                  setModifier((m) => (m === 'STO' ? 'NONE' : 'STO'));
                  showToast('اختر حرفاً A-F أو X أو Y أو M');
                }
              }}
            />
            <SciKey
              alphaLbl="cot"
              main="ENG"
              title="صيغة هندسية (×10³ⁿ)"
              onPress={() => {
                if (modifier === 'ALPHA') insertAtCursor('cot(');
                else handleENG();
              }}
            />
            <SciKey
              shiftLbl="%"
              alphaLbl={
                <span>
                  cot<sup className="text-[7px]">−1</sup>
                </span>
              }
              main="("
              onPress={() => {
                if (modifier === 'SHIFT') insertAtCursor('%', true);
                else if (modifier === 'ALPHA') insertAtCursor('acot(');
                else insertAtCursor('(');
              }}
            />
            <SciKey
              shiftLbl=","
              alphaLbl={<span className="italic">x</span>}
              main=")"
              onPress={() => {
                if (modifier === 'STO') handleStoreVariable('x');
                else if (modifier === 'SHIFT') insertAtCursor(',');
                else if (modifier === 'ALPHA') insertAtCursor('x');
                else insertAtCursor(')');
              }}
            />
            <SciKey
              shiftLbl="a b/c"
              alphaLbl={<span className="italic">y</span>}
              main="S⇔D"
              title="تحويل بين كسر وعشري"
              onPress={() => {
                if (modifier === 'STO') handleStoreVariable('y');
                else if (modifier === 'ALPHA') insertAtCursor('y');
                else handleToggleSD();
              }}
            />
            <SciKey
              shiftLbl="M−"
              alphaLbl="M"
              main="M+"
              title="جمع أو طرح (SHIFT) من الذاكرة M"
              onPress={() => {
                if (modifier === 'STO') handleStoreVariable('m');
                else if (modifier === 'ALPHA') insertAtCursor('m');
                else if (modifier === 'SHIFT') {
                  setVars((prev) => ({ ...prev, m: prev.m - lastNumericResult }));
                  showToast('طُرح من M');
                  setModifier('NONE');
                } else {
                  setVars((prev) => ({ ...prev, m: prev.m + lastNumericResult }));
                  showToast('جُمع إلى M');
                }
              }}
            />
          </div>

          {/* 4×5 Standard Numpad (Exact Casio fx-991EX Layout) */}
          <div className="grid grid-cols-5 gap-2">
            {/* Row 1: 7 8 9 DEL AC */}
            <NumKey
              shiftLbl="CONST"
              main="7"
              onPress={() => {
                if (modifier === 'SHIFT') {
                  setActiveDrawer('constants');
                  setModifier('NONE');
                } else insertAtCursor('7');
              }}
            />
            <NumKey
              shiftLbl="CONV"
              main="8"
              onPress={() => {
                if (modifier === 'SHIFT') {
                  setActiveDrawer('conv');
                  setModifier('NONE');
                } else insertAtCursor('8');
              }}
            />
            <NumKey
              shiftLbl="CLR"
              alphaLbl="∞"
              main="9"
              onPress={() => {
                if (modifier === 'SHIFT') {
                  handleClearAll();
                  setHistory([]);
                  showToast('تم مسح الكل والسجل');
                } else if (modifier === 'ALPHA') insertAtCursor('∞');
                else insertAtCursor('9');
              }}
            />
            <NumKey
              variant="action"
              main="DEL"
              title="حذف آخر رمز"
              onPress={handleBackspace}
            />
            <NumKey
              variant="action"
              main="AC"
              title="مسح الشاشة بالكامل"
              onPress={handleClearAll}
            />

            {/* Row 2: 4 5 6 × ÷ */}
            <NumKey main="4" onPress={() => insertAtCursor('4')} />
            <NumKey main="5" onPress={() => insertAtCursor('5')} />
            <NumKey main="6" onPress={() => insertAtCursor('6')} />
            <NumKey
              variant="op"
              shiftLbl="nPr"
              alphaLbl="GCD"
              main="×"
              onPress={() => {
                if (modifier === 'SHIFT') insertAtCursor('npr(,)', false, 2);
                else if (modifier === 'ALPHA') insertAtCursor('gcd(,)', false, 2);
                else insertAtCursor('×', true);
              }}
            />
            <NumKey
              variant="op"
              shiftLbl="nCr"
              alphaLbl="LCM"
              main="÷"
              onPress={() => {
                if (modifier === 'SHIFT') insertAtCursor('ncr(,)', false, 2);
                else if (modifier === 'ALPHA') insertAtCursor('lcm(,)', false, 2);
                else insertAtCursor('÷', true);
              }}
            />

            {/* Row 3: 1 2 3 + − */}
            <NumKey main="1" onPress={() => insertAtCursor('1')} />
            <NumKey main="2" onPress={() => insertAtCursor('2')} />
            <NumKey main="3" onPress={() => insertAtCursor('3')} />
            <NumKey
              variant="op"
              shiftLbl="Pol"
              alphaLbl="ceil"
              main="+"
              onPress={() => {
                if (modifier === 'SHIFT') insertAtCursor('pol(,)', false, 2);
                else if (modifier === 'ALPHA') insertAtCursor('ceil(');
                else insertAtCursor('+', true);
              }}
            />
            <NumKey
              variant="op"
              shiftLbl="Rec"
              alphaLbl="floor"
              main="−"
              onPress={() => {
                if (modifier === 'SHIFT') insertAtCursor('rec(,)', false, 2);
                else if (modifier === 'ALPHA') insertAtCursor('floor(');
                else insertAtCursor('−', true);
              }}
            />

            {/* Row 4: 0 . ×10ˣ Ans = */}
            <NumKey
              shiftLbl="COPY"
              alphaLbl="PASTE"
              main="0"
              onPress={() => {
                if (modifier === 'SHIFT') {
                  handleCopyLCD();
                  setModifier('NONE');
                } else if (modifier === 'ALPHA') {
                  handlePasteExpr();
                  setModifier('NONE');
                } else insertAtCursor('0');
              }}
            />
            <NumKey
              shiftLbl="Ran#"
              alphaLbl="RanInt"
              main="."
              onPress={() => {
                if (modifier === 'SHIFT') insertAtCursor('Ran#');
                else if (modifier === 'ALPHA') insertAtCursor('randint(1,10)');
                else insertAtCursor('.');
              }}
            />
            <NumKey
              shiftLbl={<span className="italic">π</span>}
              alphaLbl={<span className="italic">e</span>}
              main={
                <span className="text-xs sm:text-sm font-bold">
                  ×10<sup className="italic text-[10px]">x</sup>
                </span>
              }
              onPress={() => {
                if (modifier === 'SHIFT') insertAtCursor('π');
                else if (modifier === 'ALPHA') insertAtCursor('e');
                else insertAtCursor('×10^');
              }}
            />
            <NumKey
              shiftLbl="%"
              alphaLbl="PreAns"
              main={<span className="text-sm sm:text-base font-bold">Ans</span>}
              onPress={() => {
                if (modifier === 'SHIFT') insertAtCursor('%', true);
                else if (modifier === 'ALPHA') insertAtCursor('PreAns');
                else insertAtCursor('Ans');
              }}
            />
            <NumKey variant="equals" main="=" onPress={handleEvaluate} />
          </div>
        </section>

        {/* Right Side History Tape */}
        <aside className="lg:col-span-5 bg-white dark:bg-[#19191F] border border-zinc-200 dark:border-[#D4AF37]/25 rounded-3xl p-5 space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-zinc-200 dark:border-[#D4AF37]/20">
            <h2 className="text-sm font-black text-zinc-950 dark:text-[#F6E2A6] flex items-center gap-2">
              <History className="w-4 h-4 text-[#D4AF37]" />
              <span>سجل العمليات ({history.length})</span>
            </h2>
            {history.length > 0 && (
              <button
                type="button"
                onClick={() => setHistory([])}
                className="text-xs font-bold text-zinc-500 hover:text-rose-500 flex items-center gap-1 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>مسح</span>
              </button>
            )}
          </div>

          {/* Accurate Shortcuts Legend */}
          <div className="p-3 rounded-2xl bg-zinc-50 dark:bg-[#0D0D10] border border-zinc-200 dark:border-[#D4AF37]/20 text-[11px] text-zinc-600 dark:text-[#B5AA92] space-y-1">
            <p className="font-black text-[#9A7218] dark:text-[#E8CE88]">طريقة الاستخدام السريعة:</p>
            <p>
              • <span className="font-mono font-bold text-[#F5C531]">SHIFT</span> للوظائف الصفراء (مثل{' '}
              <span className="font-mono">π، ³√x، sin⁻¹، nPr، d/dx</span>).
            </p>
            <p>
              • <span className="font-mono font-bold text-[#A896FF]">ALPHA</span> للوظائف البنفسجية (مثل{' '}
              <span className="font-mono">e، cot، GCD، LCM، A–F، x، y</span>).
            </p>
            <p>
              • <span className="font-mono font-bold">S⇔D</span> للتحويل بين الكسر والعشري، و{' '}
              <span className="font-mono font-bold">SHIFT + S⇔D</span> للكسر المختلط.
            </p>
          </div>

          {history.length === 0 ? (
            <div className="py-10 text-center text-xs text-zinc-500 dark:text-[#B5AA92]">
              ستظهر نتائج حساباتك هنا للرجوع إليها في أي وقت.
            </div>
          ) : (
            <div className="space-y-2 max-h-[400px] overflow-y-auto pr-1">
              {history.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setExpression(item.expr);
                    setCursorPos(item.expr.length);
                    setDisplayResult(item.result);
                    setAngleUnit(item.angleUnit);
                    setJustEvaluated(false);
                  }}
                  dir="ltr"
                  className="w-full p-3 rounded-2xl bg-zinc-50 dark:bg-[#0D0D10] border border-zinc-200 dark:border-[#D4AF37]/20 hover:border-[#D4AF37] text-left transition-colors cursor-pointer"
                >
                  <div className="flex items-center justify-between text-[10px] font-mono text-zinc-400">
                    <span>{item.angleUnit}</span>
                    <span>استعادة</span>
                  </div>
                  <div className="font-mono text-xs text-zinc-600 dark:text-[#B5AA92] truncate">
                    {item.expr}
                  </div>
                  <div className="font-mono text-base font-black text-[#9A7218] dark:text-[#F3DFA2] tabular-nums">
                    = {item.result}
                  </div>
                </button>
              ))}
            </div>
          )}
        </aside>
      </div>
    </div>
  );
};
