// What the Privacy page says about the company that serves a build (add-cloudflare-pages-target, design decision 5).
// Draft words for the owner. The build names its host with PDFKARO_HOST, checked in astro.config.mjs; with none it is
// GitHub Pages, which serves the preview.
// A page must differ between hosts only in what is written here.

export type HostWords = {
  /** The company, as the page names it. */
  name: string;
  /** The service, before ", a service run by". */
  service: string;
  /** How old a browser's copies of the programs get before it asks again: the host's Cache-Control for them. */
  copiesAge: string;
  /** Added after "The site sets no cookies", or empty. */
  cookies: string;
  /** Added after "this site's own address", or empty. */
  sharedAddress: string;
  /** What the host may do on its own, one paragraph each, after the paragraph that names it. */
  ownDoings: readonly string[];
};

export const hosts = {
  github: {
    name: 'GitHub',
    service: 'GitHub Pages',
    copiesAge: 'about 10 minutes old',
    cookies: '',
    sharedAddress: ', which on GitHub Pages is shared by every site of the same GitHub account',
    ownDoings: [],
  },
  cloudflare: {
    name: 'Cloudflare',
    service: 'Cloudflare Pages',
    // max-age=86400 in deploy/cloudflare/_headers.
    copiesAge: 'about a day old',
    cookies: ' Cloudflare, the company that serves the site, may set a cookie if it checks that you are not a robot. “Who serves the site” below says more.',
    sharedAddress: '',
    ownDoings: [
      'Cloudflare counts the requests it answers and may show totals to the account that runs this site, such as how many there were and from which countries. The site adds nothing to the pages for this.',
      'Cloudflare may ask your browser to tell it when a request to this site fails. Your browser, not the page, sends that report, so the rule described above does not stop it. The report goes to Cloudflare and can hold the address asked for, the page you were on, the error and the time it took, and comes with your IP address. It does not hold your file, its name or a password.',
      'If Cloudflare suspects that a visit is an attack or comes from a robot, it may show its own check before the page. That check may set a cookie.',
    ],
  },
} as const satisfies Record<string, HostWords>;

/** The words for a host the build names. A host with no words stops the build. */
export function hostWords(id: string): HostWords {
  if (!Object.hasOwn(hosts, id)) throw new Error(`The Privacy page has no words for the host "${id}".`);
  return hosts[id as keyof typeof hosts];
}

/** The words for the host of the build being made. */
export const buildHost = (): HostWords => hostWords(__PDFKARO_HOST__);
