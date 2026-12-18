/** Safe local illustrations: no approvals, accounts, emails or destructive reset. */
async function seedPublicOnboarding(runtime, token) {
  const O = "/api/organization",
    base = O + "/platform/subscription-requests";
  const catalogue = await runtime.api(
    "GET",
    O + "/platform/plans?active=true&pageSize=100",
    token,
  );
  const plan = catalogue.items.find((p) => p.code === "STANDARD");
  for (const [i, state] of ["PENDING", "PROCESSING", "REJECTED"].entries()) {
    const number = i + 1;
    const email = `servio-contact-${number}@example.invalid`;
    const lookup = `${base}?q=${encodeURIComponent(email)}&pageSize=100`;
    const found = await runtime.api(
      "GET",
      lookup,
      token,
    );
    // Match older fixtures by their stable demo email even if they used a different tax-code format.
    if (found.items.some((r) => r.contactEmail === email)) continue;
    const profile = {
      legalName: `Minh họa đăng ký Servio ${number}`,
      taxCode: `000000420${number}`,
      address: "Địa chỉ minh họa PBL6",
      contactName: "Người liên hệ demo",
      email,
      phone: "0900000000",
      adminName: "Quản trị viên demo",
      adminEmail: `servio-admin-${number}@example.invalid`,
      needs: "Dữ liệu minh họa; không phải yêu cầu thương mại thật.",
      ...(plan ? {
        interestedPlanId: plan.id,
        estimatedEquipment: plan.equipmentLimit,
        estimatedUsers: plan.userLimit,
        estimatedBranches: plan.branchLimit,
      } : { estimatedEquipment: 300, estimatedUsers: 10, estimatedBranches: 2 }),
    };
    await runtime.api(
      "POST",
      O + "/public/subscription-requests",
      null,
      { ...profile, consent: true },
      201,
      { "Idempotency-Key": `6ddcb1cf-8eee-4aa3-9d89-310c055c200${number}` },
    );
    const rows = await runtime.api(
        "GET",
        lookup,
        token,
      ),
      row = rows.items.find((r) => r.contactEmail === email);
    if (!row) throw new Error("Demo request missing after submission");
    if (state === "PROCESSING")
      await runtime.api("PATCH", `${base}/${row.id}`, token, {
        version: row.version,
        verified: profile,
        notes: "Đã liên hệ; đang xác minh thỏa thuận demo.",
      });
    if (state === "REJECTED")
      await runtime.api(
        "POST",
        `${base}/${row.id}/reject`,
        token,
        {
          version: row.version,
          reason: "Demo: doanh nghiệp chưa có nhu cầu triển khai.",
        },
        201,
      );
  }
}
module.exports = { seedPublicOnboarding };
