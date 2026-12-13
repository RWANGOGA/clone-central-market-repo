import type { Customer } from '@/db/schema';

export type CustomerDto = Pick<
  Customer,
  | 'id'
  | 'fullName'
  | 'phone'
  | 'email'
  | 'region'
  | 'district'
  | 'county'
  | 'subCounty'
  | 'parish'
  | 'village'
  | 'placeId'
  | 'address'
>;

/** Explicit public projection: credential and internal fields never leave the API. */
export function toCustomerDto(customer: Customer): CustomerDto {
  return {
    id: customer.id,
    fullName: customer.fullName,
    phone: customer.phone,
    email: customer.email,
    region: customer.region,
    district: customer.district,
    county: customer.county,
    subCounty: customer.subCounty,
    parish: customer.parish,
    village: customer.village,
    placeId: customer.placeId,
    address: customer.address,
  };
}
