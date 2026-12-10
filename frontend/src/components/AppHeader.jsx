import { Link } from "react-router-dom";
import BrandMark from "./BrandMark.jsx";

function AppHeader({ children, actions }) {
    return (
        <header className="nav-bar">
            <a className="skip-link" href="#main-content">Skip to content</a>
            <div className="nav-inner">
                <Link to="/" className="logo"><BrandMark />GitView</Link>
                {children}
                <div className="nav-actions">{actions}</div>
            </div>
        </header>
    );
}

export default AppHeader;
