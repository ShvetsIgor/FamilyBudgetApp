/** Installing the worker for the first time is not an update. */
import { describe, it, expect, afterEach } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { Provider } from 'react-redux';
import { store } from '@/store/store';
import { UpdateBanner } from '@/shared/components/UpdateBanner';

class FakeContainer extends EventTarget {
  ready = new Promise<ServiceWorkerRegistration>(() => {});
  constructor(public controller: object | null) { super(); }
}
const mount = (controller: object | null) => {
  const sw = new FakeContainer(controller);
  Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: sw });
  render(<Provider store={store}><UpdateBanner /></Provider>);
  return () => act(() => { sw.dispatchEvent(new Event('controllerchange')); });
};
afterEach(() => { cleanup(); Reflect.deleteProperty(navigator, 'serviceWorker'); });

describe('UpdateBanner', () => {
  it('stays silent on the first install, then reports the next version', () => {
    const change = mount(null);
    change();
    expect(screen.queryByRole('button')).toBeNull();
    change();
    expect(screen.getByRole('button')).toBeInTheDocument();
  });
  it('reports an update to a page that already had a worker', () => {
    mount({})();
    expect(screen.getByRole('button')).toBeInTheDocument();
  });
});
