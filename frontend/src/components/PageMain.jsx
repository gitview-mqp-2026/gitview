import { createContext, useContext, useLayoutEffect, useRef } from "react";
import { useLocation } from "react-router-dom";

const PageFocusContext = createContext(null);

export function PageFocus({ children }) {
    const { pathname } = useLocation();
    const previousPath = useRef(pathname);
    return <PageFocusContext value={previousPath}>{children}</PageFocusContext>;
}

export default function PageMain({ children, ...props }) {
    const { pathname } = useLocation();
    const previousPath = useContext(PageFocusContext);
    const main = useRef(null);

    useLayoutEffect(() => {
        if (previousPath.current === pathname) return;
        previousPath.current = pathname;
        main.current.focus({ preventScroll: true });
    }, [pathname, previousPath]);

    return <main {...props} id="main-content" ref={main} tabIndex={-1}>{children}</main>;
}
