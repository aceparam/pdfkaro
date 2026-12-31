import { useInputValue } from '../../hooks/useInputValue';
import { filterGroups, isSearching, matchStatus } from '../../tools/filter';
import type { HomeGroup } from '../../tools/queries';
import { ToolList } from '../ToolList/ToolList';
import styles from './ToolDirectory.module.css';

type Props = {
  /** The label of the filter box. */
  label: string;
  /** A few words to type, shown faintly in the empty box. The label never depends on them. */
  example: string;
  /** Groups to list, each with its tools. Groups with no tools should not be passed. */
  groups: HomeGroup[];
  /** The id of the filter input. Change it if two directories share a page. */
  inputId?: string;
};

/**
 * The groups of tools, each a box that opens the group's own page, with a box to type in
 * that lists the tools that match instead.
 *
 * The group links are plain links, so they work with no script. Every tool is in the
 * served HTML too, hidden until something is typed.
 */
export function ToolDirectory({ label, example, groups, inputId = 'tool-filter' }: Props) {
  const phrase = useInputValue(inputId);

  const { groups: filtered, count } = filterGroups(groups, phrase);
  const status = matchStatus(phrase, count);
  const searching = isSearching(phrase);

  return (
    <div>
      <div className={`field ${styles.search}`}>
        <label htmlFor={inputId}>{label}</label>
        <input id={inputId} type="text" autoComplete="off" spellCheck={false} placeholder={example} />
      </div>
      {/* The count is for screen readers. The words for no match are shown to everyone. */}
      <p role="status" className={count === 0 ? styles.none : 'visually-hidden'}>
        {status}
      </p>
      {/* Each group is a white box in a grid. A group the filter hides keeps the hidden attribute, so the grid closes up. */}
      <div className={searching ? styles.results : styles.groups}>
        {filtered.map((group) => (
          <section key={group.id} className="box" hidden={group.shown === 0}>
            <h2 className={styles.heading}>
              <a href={group.href}>{group.name}</a>
            </h2>
            <p className={styles.intro} hidden={searching}>
              {group.intro} <span className={styles.count}>{group.items.length === 1 ? '1 tool' : `${group.items.length} tools`}</span>
            </p>
            <div hidden={!searching}>
              <ToolList items={group.items} />
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
