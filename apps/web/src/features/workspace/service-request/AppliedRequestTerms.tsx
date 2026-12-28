import { serviceLabels } from '../service-detail-data';
import { asRow } from '../workspace-data';

export function AppliedRequestTerms({
  policy,
  recorded = true,
}: {
  policy?: Record<string, unknown> | null;
  recorded?: boolean;
}) {
  if (!policy) return <p>Hồ sơ chưa ghi nhận bộ điều khoản riêng cho máy.</p>;
  const source =
    policy.schema === 'seller-warranty.v1' ? asRow(policy.terms) : policy;
  return (
    <div className="sm-request-terms">
      {typeof source.name === 'string' && <strong>{source.name}</strong>}
      {typeof source.terms === 'string' && (
        <p className="sd-prose">{source.terms}</p>
      )}
      {Array.isArray(source.coveredCauses) && (
        <p>
          <b>Nguyên nhân được bảo hành</b>{' '}
          {source.coveredCauses
            .map((c) => serviceLabels[String(c)] ?? String(c))
            .join(', ')}
        </p>
      )}
      {typeof source.coverage === 'string' && <p>{source.coverage}</p>}
      {typeof source.scope === 'string' && <p>{source.scope}</p>}
      {typeof source.coveredCauses === 'string' && (
        <p>
          <b>Nguyên nhân được bảo hành</b> {source.coveredCauses}
        </p>
      )}
      {typeof source.customerTerms === 'string' && (
        <p>{source.customerTerms}</p>
      )}
      {Array.isArray(source.exclusions) && (
        <div>
          <b>Loại trừ</b>
          <ul>
            {source.exclusions.map((e, i) => (
              <li key={i}>
                {typeof e === 'string'
                  ? e
                  : [asRow(e).code, asRow(e).text ?? asRow(e).reason]
                      .filter((v) => typeof v === 'string')
                      .join(' · ')}
              </li>
            ))}
          </ul>
        </div>
      )}
      {typeof source.exclusions === 'string' && (
        <p>
          <b>Loại trừ</b> {source.exclusions}
        </p>
      )}
      {typeof source.notes === 'string' && <p>{source.notes}</p>}
      <small>
        {recorded
          ? 'Điều khoản lưu cho đúng thiết bị khi tiếp nhận yêu cầu.'
          : 'Điều khoản hiện tại của thiết bị; chưa ghi nhận quyết định xử lý.'}
      </small>
    </div>
  );
}
