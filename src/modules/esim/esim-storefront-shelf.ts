/**
 * Lean storefront projection for browse/list payloads.
 * Keeps pricing + identity; drops long coverage/operator prose that ballooned after catalog expand.
 */

export type ShelfOfferLike = {
  providerDescription?: string;
  summary?: string;
  shortInfo?: string;
  otherInfo?: string;
  operatorInfo?: string[];
  fairUsagePolicy?: string;
  activationPolicy?: string;
  apnType?: string;
  apnValue?: string;
  networks?: string[];
  operatorImageUrl?: string;
  countryImageUrl?: string;
  photo?: string | null;
};

export function toShelfOffer<T extends ShelfOfferLike>(offer: T): T {
  return {
    ...offer,
    providerDescription: '',
    summary: '',
    shortInfo: '',
    otherInfo: '',
    operatorInfo: [],
    fairUsagePolicy: '',
    activationPolicy: '',
    apnType: '',
    apnValue: '',
    networks: [],
    operatorImageUrl: '',
    countryImageUrl: offer.photo ? '' : (offer.countryImageUrl ?? ''),
  };
}

export function toShelfOffers<T extends ShelfOfferLike>(offers: T[]): T[] {
  return offers.map((offer) => toShelfOffer(offer));
}
