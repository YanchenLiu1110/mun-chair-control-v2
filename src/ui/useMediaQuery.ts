import { useEffect, useState } from 'react';

/**
 * 订阅一条 media query。
 *
 * 为什么不用 CSS 的 display:none 隐藏侧栏：控制台是 grid，被隐藏的元素仍算一个
 * grid item，会占掉一格（甚至隐式新开一行），剩下的卡片被挤成半屏高。
 * 所以宽屏专属的整栏必须在 JSX 里直接不渲染。
 */
export function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return true;
    return window.matchMedia(query).matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mql = window.matchMedia(query);
    const onChange = () => setMatches(mql.matches);
    onChange();
    mql.addEventListener('change', onChange);
    return () => mql.removeEventListener('change', onChange);
  }, [query]);

  return matches;
}
