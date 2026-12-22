import type { SiteLink } from '../../site';
import styles from './SiteFooter.module.css';

type Props = {
  links: SiteLink[];
};

/** A row of plain text links, or nothing while no site page is ready to be linked. */
export function SiteFooter({ links }: Props) {
  if (links.length === 0) return null;
  return (
    <footer className={styles.footer}>
      {links.map((link) => (
        <a key={link.href} href={link.href}>
          {link.label}
        </a>
      ))}
    </footer>
  );
}
