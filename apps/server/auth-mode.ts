const value = process.env.SIMPLEAUTH;
if (value !== undefined && value !== 'true' && value !== 'false') {
  throw new Error('SIMPLEAUTH must be true or false.');
}
export const simpleAuth = value === 'true';
if (simpleAuth && process.env.NODE_ENV === 'production') {
  throw new Error('SIMPLEAUTH is only available for local development and testing.');
}
