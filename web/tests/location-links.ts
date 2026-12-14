import { expect, type Locator } from '@playwright/test';

export async function assertLocationLinks(scope: Locator, lat: number, lng: number): Promise<void> {
  const destinations = {
    Панорама: `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${lat},${lng}`,
    'Google Earth': `https://earth.google.com/web/search/${lat},${lng}/`,
    Топокарта: `https://mapy.com/fnc/v1/showmap?mapset=outdoor&center=${lng},${lat}&zoom=4&marker=true`,
    Растительность: `https://www.arcgis.com/apps/mapviewer/index.html?layers=cfcb7609de5f478eb7666240902d4d3d&center=${lng},${lat}&level=4&marker=${lng},${lat}`,
  };
  for (const [name, href] of Object.entries(destinations)) {
    const link = scope.getByRole('link', { name, exact: true });
    await expect(link).toBeVisible();
    await expect(link).toHaveAttribute('href', href);
    await expect(link).toHaveAttribute('target', '_blank');
  }
}
