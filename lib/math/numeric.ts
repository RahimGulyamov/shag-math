// Intentionally small: a number, scientific notation or one fraction. No eval.
export function parseNumeric(value: string): number | null {
  const number = "[+-]?(?:\\d+(?:[.,]\\d*)?|[.,]\\d+)(?:[eE][+-]?\\d{1,3})?";
  const match = value
    .trim()
    .match(new RegExp(`^(${number})(?:\\s*/\\s*(${number}))?$`));
  if (!match || value.length > 100) return null;
  const a = Number(match[1].replace(",", "."));
  const b = match[2] ? Number(match[2].replace(",", ".")) : 1;
  const result = a / b;
  return b !== 0 && Number.isFinite(result) ? result : null;
}
export function checkNumeric(expected: number | undefined, submitted: string) {
  if (expected === undefined)
    return {
      supported: false,
      explanation:
        "Для этой задачи требуется содержательная проверка; числового эталона нет.",
    };
  const value = parseNumeric(submitted);
  if (value === null)
    return {
      supported: true,
      parsed: false,
      explanation: "Нужны число или дробь без единиц измерения.",
    };
  return {
    supported: true,
    parsed: true,
    value,
    matches:
      Math.abs(value - expected) <= Math.max(1e-4, Math.abs(expected) * 1e-3),
    explanation:
      "Совпадение числа не подтверждает правильность рассуждений. Проверяется основная числовая величина задачи; остальные части проверяются по критериям.",
  };
}
