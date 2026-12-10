
import { Bell, UserCircle } from "lucide-react";
import { useAuth } from "../../context/AuthContext";

const Navbar = () => {
    const { user } = useAuth();

    return (
        <header className="app-navbar">
            <div>
                <span className="navbar-eyebrow">WORKSPACE</span>
                <h2>Overview</h2>
            </div>

            <div className="navbar-actions">
                <button className="navbar-icon-button" aria-label="Notifications">
                    <Bell size={19} />
                </button>

                <div className="navbar-user">
                    <UserCircle size={29} />
                    <div>
                        <strong>{user?.name || "User"}</strong>
                        <span>{user?.email || ""}</span>
                    </div>
                </div>
            </div>
        </header>
    );
};

export default Navbar;
