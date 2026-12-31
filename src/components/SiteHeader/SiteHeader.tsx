import type { SiteLink } from '../../site';
import styles from './SiteHeader.module.css';

type Props = {
  siteName: string;
  /** Where the site name links to: the home page. */
  homeHref: string;
  links: SiteLink[];
};

/** A full-width bar: the logo and site name as one link, then plain links. It scrolls away with the page. */
export function SiteHeader({ siteName, homeHref, links }: Props) {
  return (
    <header className={styles.header}>
      <div className={`frame ${styles.row}`}>
        <a className={styles.name} href={homeHref}>
          {/* scripts/site-icon.mjs draws the same shapes for the browser tab. */}
          <svg className={styles.logo} viewBox="0 0 32 32" aria-hidden="true" focusable="false">
            <path className={styles.sheet} d="M6 2h14l7 7v21H6z" />
            <path className={styles.corner} d="M20 2l7 7h-7z" />
            <path className={styles.tick} d="M11 17l4 4 7-8" />
          </svg>
          {siteName}
        </a>
        {links.map((link) => (
          <a key={link.href + link.label} href={link.href}>
            {link.label}
          </a>
        ))}
      </div>
    </header>
  );
}
