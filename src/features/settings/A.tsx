import { openExternal } from '../../ui/links';

/** A link out of the app (opened in the browser; its host is one of links.ts's). */
export function A({ href, children }: { href: string; children: string }) {
  return (
    <a
      href={href}
      onClick={(e) => {
        e.preventDefault();
        openExternal(href);
      }}
    >
      {children}
    </a>
  );
}
