import { openExternal } from '../../ui/links';

/** Where the code and the releases are (opened in the browser; github.com is allowlisted). */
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

