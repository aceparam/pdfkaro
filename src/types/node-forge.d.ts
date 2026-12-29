// node-forge ships no types. Its parts are imported one file at a time (src/workers/certificates.ts) and given to the
// engine under the small type it uses (`CertificateLibrary` in src/engines/certificate.ts), so nothing more is claimed.
declare module 'node-forge/lib/*' {
  const part: unknown;
  export default part;
}
