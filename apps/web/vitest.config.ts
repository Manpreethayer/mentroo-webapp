import shared from '../../vitest.shared';

export default { ...shared, resolve: { alias: { '@': `${import.meta.dirname}/src` } } };
