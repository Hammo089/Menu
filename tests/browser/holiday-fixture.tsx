import { createRoot } from 'react-dom/client';
import { HolidayDecor } from '../../src/HolidayEffect';
export function mountHolidayFixture(host: Element) {
  const root = createRoot(host);
  const resize = (size: number) =>
    root.render(
      <HolidayDecor
        settings={{ holidayMode: 'christmas', holidayDecorScale: size, holidaySantaScale: size }}
      />,
    );
  resize(60);
  return resize;
}
