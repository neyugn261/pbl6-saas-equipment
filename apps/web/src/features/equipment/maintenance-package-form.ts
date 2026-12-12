export interface PackageWorkPlan {
  id: string;
  name: string;
  occurrences: number[];
  checklist: {
    id: string;
    title: string;
    action: string;
    instructions: string;
    required: boolean;
    allowNotApplicable: boolean;
  }[];
}
export interface ServicePackageBody {
  name: string;
  durationMonths: number;
  frequencyUnit: string;
  frequencyValue: number;
  occurrenceCount: number;
  price: string;
  currency: string;
  plans: PackageWorkPlan[];
}

/** Month/year packages can be counted before the customer's handover date is known. */
export function packageCadence(
  durationMonths: number,
  frequencyValue: number,
  unit: string,
) {
  const valid =
    Number.isInteger(durationMonths) &&
    durationMonths >= 1 &&
    durationMonths <= 120 &&
    Number.isInteger(frequencyValue) &&
    frequencyValue >= 1 &&
    frequencyValue <= 10000;
  const cycleMonths = frequencyValue * (unit === "YEAR" ? 12 : 1);
  const count =
    valid && ["MONTH", "YEAR"].includes(unit)
      ? Math.floor(durationMonths / cycleMonths)
      : 0;
  const error = !valid
    ? "Nhập thời hạn 1–120 tháng và chu kỳ là số nguyên dương."
    : !["MONTH", "YEAR"].includes(unit)
      ? "Lịch theo ngày/tuần cần giữ cam kết số lần đã lưu."
      : !count
        ? "Chu kỳ bảo trì không được dài hơn thời hạn gói."
        : "";
  return {
    count,
    cycleMonths,
    error,
    offsets: Array.from({ length: count }, (_, i) => (i + 1) * cycleMonths),
    remainderMonths: count ? durationMonths - count * cycleMonths : 0,
  };
}

export function resizePackagePlans(plans: PackageWorkPlan[], count: number) {
  const used = new Set<number>();
  const next = plans.map((plan) => ({
    ...plan,
    occurrences: plan.occurrences.filter((n) => {
      if (n < 1 || n > count || used.has(n)) return false;
      used.add(n);
      return true;
    }),
  }));
  if (next[0])
    for (let n = 1; n <= count; n++)
      if (!used.has(n)) next[0].occurrences.push(n);
  return next.map((plan) => ({
    ...plan,
    occurrences: [...plan.occurrences].sort((a, b) => a - b),
  }));
}

/** Selecting a visit transfers it, so two work plans cannot claim the same visit. */
export function assignPackageVisit(
  plans: PackageWorkPlan[],
  planId: string,
  visit: number,
  selected: boolean,
) {
  return plans.map((plan) => ({
    ...plan,
    occurrences:
      plan.id === planId
        ? selected
          ? [...new Set([...plan.occurrences, visit])].sort((a, b) => a - b)
          : plan.occurrences.filter((n) => n !== visit)
        : selected
          ? plan.occurrences.filter((n) => n !== visit)
          : plan.occurrences,
  }));
}

export function packagePlanError(plans: PackageWorkPlan[], count: number) {
  if (!plans.length) return "Thêm ít nhất một kế hoạch công việc.";
  if (
    plans.some(
      (plan) =>
        !plan.name.trim() ||
        !plan.checklist.length ||
        plan.checklist.some((task) => !task.title.trim()),
    )
  )
    return "Bổ sung tên kế hoạch và nội dung công việc cho từng kế hoạch.";
  const visits = plans.flatMap((plan) => plan.occurrences);
  const missing = Array.from({ length: count }, (_, i) => i + 1).filter(
    (n) => !visits.includes(n),
  );
  if (missing.length)
    return `Chọn kế hoạch cho lần bảo trì: ${missing.join(", ")}.`;
  if (
    new Set(visits).size !== visits.length ||
    visits.some((n) => !Number.isInteger(n) || n < 1 || n > count)
  )
    return "Mỗi lần bảo trì phải thuộc đúng một kế hoạch trong thời hạn gói.";
  if (plans.some((plan) => !plan.occurrences.length))
    return "Mỗi kế hoạch cần áp dụng cho ít nhất một lần bảo trì. Bỏ kế hoạch không sử dụng.";
  return "";
}
