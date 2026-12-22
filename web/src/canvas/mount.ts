interface MountOptions {
  html: string;
  classes?: readonly string[];
}

/** Adds a widget's markup and classes to its host until `signal` aborts. */
export function mountMarkup(
  host: HTMLElement,
  { html, classes = [] }: MountOptions,
  signal: AbortSignal
): void {
  const hadClass = host.hasAttribute('class');
  const addedClasses = classes.filter((name) => !host.classList.contains(name));
  const childCount = host.childNodes.length;

  host.insertAdjacentHTML('beforeend', html);
  host.classList.add(...addedClasses);
  const nodes = Array.from(host.childNodes).slice(childCount);

  // Undoes only what was added here: other code may have changed the host meanwhile.
  signal.addEventListener('abort', () => {
    for (const node of nodes) node.remove();
    host.classList.remove(...addedClasses);
    if (!hadClass && host.classList.length === 0) host.removeAttribute('class');
  });
}
