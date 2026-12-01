import { brand } from './brand';
import { useWindowDimensions } from 'react-native';

/** Phone: 2 columns, small tablet: 3, big tablet / landscape: 4, 1300+: 5. */
export function useGrid() {
  const { width } = useWindowDimensions();
  // Full-screen on tablets (design tokens: layout.max 1600): columns scale with the width, no centred narrow column.
  const columns = width >= 1300 ? 5 : width >= 1000 ? 4 : width >= 640 ? 3 : 2;
  const gutter = width >= 640 ? brand.layout.gutterTablet : brand.layout.gutterPhone;
  const content = Math.min(width, brand.layout.max);
  return { width, columns, gutter, content, tablet: width >= 640 };
}
