// Builds Schema.org Product + Offer JSON-LD (safe pure JSON for Trusted Types).
export interface ProductJsonLdInput {
  name: string;
  url: string;
  image?: string | null;
  priceEgp: number;
  inStock?: boolean;
  storeName?: string;
}

export function buildProductJsonLd(input: ProductJsonLdInput): string {
  const doc: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: input.name.slice(0, 180),
    url: input.url,
    offers: {
      '@type': 'Offer',
      priceCurrency: 'EGP',
      price: Math.max(0, Math.round(input.priceEgp)),
      availability: input.inStock === false ? 'https://schema.org/OutOfStock' : 'https://schema.org/InStock',
      ...(input.storeName ? { seller: { '@type': 'Organization', name: input.storeName } } : {}),
    },
  };
  if (input.image && input.image.startsWith('https://')) doc.image = input.image;
  return JSON.stringify(doc);
}
