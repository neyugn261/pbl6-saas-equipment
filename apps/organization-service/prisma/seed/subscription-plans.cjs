const plans = require('../../../../scripts/demo/subscription-plans.json');

/** Development only. Insert missing codes; never change prices, limits or active flags. */
async function seedSubscriptionPlans(db, nodeEnv = process.env.NODE_ENV) {
  if (nodeEnv && nodeEnv !== 'development') {
    throw new Error('Refusing to seed illustrative subscription plans outside development');
  }
  return db.subscriptionPlan.createMany({
    data: plans.map(plan => ({
      ...plan,
      active: true,
      description: 'Dữ liệu minh họa PBL6; không phải bảng giá thương mại đã duyệt.',
    })),
    skipDuplicates: true,
  });
}
module.exports = { seedSubscriptionPlans };
