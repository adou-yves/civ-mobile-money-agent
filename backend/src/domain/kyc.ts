import { Customer, OperationType, Xof } from './types.js';

export interface KycPolicy {
  /**
   * Operations at or above this amount need the customer's ID recorded.
   * Take the value from the operators' agent contracts and current BCEAO/CENTIF
   * guidance; it is configuration, not a constant.
   */
  idRequiredFromXof: Xof;
  /** Operation types that involve a customer at the counter. */
  appliesTo: OperationType[];
}

export interface KycCheck {
  required: boolean;
  missing: Array<'phone' | 'idType' | 'idNumber'>;
}

export function checkKyc(
  policy: KycPolicy,
  type: OperationType,
  amount: Xof,
  customer?: Customer,
): KycCheck {
  if (!policy.appliesTo.includes(type)) return { required: false, missing: [] };
  const missing: KycCheck['missing'] = [];
  if (!customer?.phone) missing.push('phone');
  const required = amount >= policy.idRequiredFromXof;
  if (required) {
    if (!customer?.idType) missing.push('idType');
    if (!customer?.idNumber) missing.push('idNumber');
  }
  return { required, missing };
}
