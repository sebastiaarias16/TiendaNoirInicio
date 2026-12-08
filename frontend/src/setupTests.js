import '@testing-library/jest-dom';

const { TextDecoder, TextEncoder } = require('util');

global.TextDecoder = global.TextDecoder || TextDecoder;
global.TextEncoder = global.TextEncoder || TextEncoder;

global.IntersectionObserver =
  global.IntersectionObserver ||
  class IntersectionObserverMock {
    observe() {}
    unobserve() {}
    disconnect() {}
    takeRecords() { return []; }
  };

if (typeof window !== 'undefined') {
  window.scrollTo = jest.fn();
}
