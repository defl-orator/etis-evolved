import {
  Atom,
  Bank,
  Brain,
  ChalkboardTeacher,
  Columns,
  Compass,
  Flask,
  Function as FunctionIcon,
  Gavel,
  GlobeHemisphereWest,
  GraduationCap,
  Leaf,
  Lightbulb,
  Megaphone,
  Mountains,
  Palette,
  TerminalWindow,
  Translate,
  TrendUp,
  UsersThree,
} from '@phosphor-icons/react';

/**
 * Умное склонение направления обучения в винительный падеж (1-в-1 из ЕТИС Reborn declension.ts).
 * Например: «Политология» → «Политологию», «Прикладная математика и информатика» → «Прикладную математику и информатику».
 */
export function declineDirection(direction: string | null | undefined): string {
  if (!direction) return '';
  const clean = direction.trim().replace(/\s+/g, ' ');
  if (clean.length > 40 || clean.split(' ').length > 4) {
    return clean;
  }

  const adjectives = /([ая]я|[ыио]й|[ое]е|[ыи]е)$/i;
  const connectors = /^(и|в|на|с|о|об|по|для|при)$/i;
  const skipWords = /^(отношения|технологии|системы|ресурсы|процессы|исследования|мероприятия)$/i;

  const words = clean.split(' ');
  let hasSeenNoun = false;
  let allowDecline = true;

  return words
    .map((word) => {
      if (!allowDecline) return word;

      const isUpper = word.length > 0 && word[0] === word[0].toUpperCase();
      let lower = word.toLowerCase();

      if (connectors.test(lower)) {
        hasSeenNoun = false;
        return word;
      }

      if (skipWords.test(lower)) {
        hasSeenNoun = true;
        return word;
      }

      if (adjectives.test(lower)) {
        if (lower.endsWith('ая')) lower = `${lower.slice(0, -2)}ую`;
        else if (lower.endsWith('яя')) lower = `${lower.slice(0, -2)}юю`;
      } else {
        if (hasSeenNoun) {
          allowDecline = false;
          return word;
        }
        if (lower.endsWith('а')) lower = `${lower.slice(0, -1)}у`;
        else if (lower.endsWith('я')) lower = `${lower.slice(0, -1)}ю`;
        hasSeenNoun = true;
      }

      if (isUpper && lower.length > 0) {
        return lower[0].toUpperCase() + lower.slice(1);
      }
      return lower;
    })
    .join(' ');
}

/**
 * Подбирает тематическую иконку Phosphor по названию направления подготовки (все 19 категорий из ЕТИС Reborn direction-icons.ts).
 */
export function DirectionIcon({
  direction,
  size = 18,
  color = 'var(--color-accent-primary)',
}: {
  direction?: string | null;
  size?: number;
  color?: string;
}) {
  const t = (direction ?? '').toLowerCase();

  // 1. Компьютерные науки, IT и безопасность
  if (
    t.includes('компьютерн') ||
    t.includes('программн') ||
    t.includes('информатик') ||
    t.includes('информационн') ||
    t.includes('кибер') ||
    t.includes('искусственн') ||
    t.includes('большие данные') ||
    t.includes('связи') ||
    t.includes('инфокоммуникац')
  ) {
    return <TerminalWindow size={size} color={color} />;
  }

  // 2. Физика, астрономия, механика, радиофизика, нанотехнологии
  if (
    t.includes('физик') ||
    t.includes('радиофизик') ||
    t.includes('механик') ||
    t.includes('фотоник') ||
    t.includes('приборостроен') ||
    t.includes('нанотехнолог') ||
    t.includes('микросистем')
  ) {
    return <Atom size={size} color={color} />;
  }

  // 3. Математика и статистика
  if (t.includes('математик') || t.includes('статистик')) {
    return <FunctionIcon size={size} color={color} />;
  }

  // 4. Химия, фармация и материаловедение
  if (
    t.includes('хим') ||
    t.includes('фармац') ||
    t.includes('полимер') ||
    t.includes('материал')
  ) {
    return <Flask size={size} color={color} />;
  }

  // 5. Биология, экология, биотехнологии
  if (
    t.includes('биолог') ||
    t.includes('эколог') ||
    t.includes('биоразнообраз') ||
    t.includes('живые системы') ||
    t.includes('генетик') ||
    t.includes('зоолог') ||
    t.includes('микробиолог') ||
    t.includes('природопользован')
  ) {
    return <Leaf size={size} color={color} />;
  }

  // 6. Геология, геофизика, разведка и недра
  if (
    t.includes('геолог') ||
    t.includes('геофизик') ||
    t.includes('ископаем') ||
    t.includes('разведк') ||
    t.includes('нефт') ||
    t.includes('газ') ||
    t.includes('гидрогеолог')
  ) {
    return <Mountains size={size} color={color} />;
  }

  // 7. География, картография, метеорология, гидрология, туризм, сервис
  if (
    t.includes('географ') ||
    t.includes('картограф') ||
    t.includes('геоинформатик') ||
    t.includes('гидрометеоролог') ||
    t.includes('гидролог') ||
    t.includes('геодези') ||
    t.includes('туризм') ||
    t.includes('гостиничн') ||
    t.includes('сервис') ||
    t.includes('зондирован')
  ) {
    return <Compass size={size} color={color} />;
  }

  // 8. Международные отношения и регионоведение
  if (
    t.includes('международные отношения') ||
    t.includes('регионоведен') ||
    t.includes('мировой')
  ) {
    return <GlobeHemisphereWest size={size} color={color} />;
  }

  // 9. Политология и государственное управление
  if (
    t.includes('политолог') ||
    t.includes('государственное') ||
    t.includes('муниципальное')
  ) {
    return <Bank size={size} color={color} />;
  }

  // 10. История и археология
  if (t.includes('истори') || t.includes('археолог') || t.includes('антрополог')) {
    return <Columns size={size} color={color} />;
  }

  // 11. Юриспруденция, право, судебная деятельность, конфликтология
  if (
    t.includes('юриспруденц') ||
    t.includes('прав') ||
    t.includes('судебн') ||
    t.includes('прокурорск') ||
    t.includes('криминалистич') ||
    t.includes('конфликтолог') ||
    t.includes('социальная работа')
  ) {
    return <Gavel size={size} color={color} />;
  }

  // 12. Филология, лингвистика, языки и перевод
  if (
    t.includes('филолог') ||
    t.includes('лингвистик') ||
    t.includes('перевод') ||
    t.includes('русский язык') ||
    t.includes('иностранн') ||
    t.includes('китайск') ||
    t.includes('литератур') ||
    t.includes('язык')
  ) {
    return <Translate size={size} color={color} />;
  }

  // 13. Журналистика, медиа, реклама и PR
  if (
    t.includes('журналистик') ||
    t.includes('медиакоммуникац') ||
    t.includes('реклам') ||
    t.includes('связи с общественностью') ||
    t.includes('контент')
  ) {
    return <Megaphone size={size} color={color} />;
  }

  // 14. Экономика, менеджмент, финансы, бизнес, таможня
  if (
    t.includes('эконом') ||
    t.includes('менеджмент') ||
    t.includes('маркетинг') ||
    t.includes('бизнес') ||
    t.includes('финанс') ||
    t.includes('таможенн') ||
    t.includes('торгов')
  ) {
    return <TrendUp size={size} color={color} />;
  }

  // 15. Психология
  if (t.includes('психолог') || t.includes('психотерап')) {
    return <Brain size={size} color={color} />;
  }

  // 16. Социология и работа с молодежью
  if (t.includes('социолог') || t.includes('молодеж')) {
    return <UsersThree size={size} color={color} />;
  }

  // 17. Философия и культурология
  if (t.includes('философ') || t.includes('культур') || t.includes('искусств')) {
    return <Lightbulb size={size} color={color} />;
  }

  // 18. Дизайн
  if (t.includes('дизайн')) {
    return <Palette size={size} color={color} />;
  }

  // 19. Педагогическое образование и логопедия
  if (
    t.includes('педагогическ') ||
    t.includes('образование') ||
    t.includes('логопед') ||
    t.includes('дефектолог')
  ) {
    return <ChalkboardTeacher size={size} color={color} />;
  }

  return <GraduationCap size={size} color={color} />;
}
