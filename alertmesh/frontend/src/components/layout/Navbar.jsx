
import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import {
    Bell,
    UserCircle,
    AlertTriangle,
    CheckCircle2,
    Clock3,
    CheckCheck,
    LoaderCircle,
    ChevronRight
} from "lucide-react";

import { useAuth } from "../../context/AuthContext";
import api from "../../services/api";

import "./Navbar.css";

const PAGE_INFO = [
    {
        path: "/",
        title: "Overview",
        description: "Monitor your workspace at a glance.",
        exact: true
    },
    {
        path: "/projects",
        title: "Projects",
        description: "Organize your services and monitoring projects."
    },
    {
        path: "/monitors",
        title: "Monitors",
        description: "Track the health of your API endpoints."
    },
    {
        path: "/incidents",
        title: "Incidents",
        description: "Investigate and manage service incidents."
    },
    {
        path: "/settings",
        title: "Settings",
        description: "Manage your account and application preferences."
    }
];

const formatNotificationDate = (date) => {
    if (!date) return "";

    const parsedDate = new Date(date);

    if (Number.isNaN(parsedDate.getTime())) {
        return "";
    }

    return parsedDate.toLocaleString([], {
        dateStyle: "medium",
        timeStyle: "short"
    });
};

const Navbar = () => {
    const { user } = useAuth();
    const navigate = useNavigate();
    const location = useLocation();

    const dropdownRef = useRef(null);

    const [notifications, setNotifications] = useState([]);
    const [unreadCount, setUnreadCount] = useState(0);

    const [isOpen, setIsOpen] = useState(false);
    const [loading, setLoading] = useState(false);
    const [markingAll, setMarkingAll] = useState(false);
    const [error, setError] = useState("");

    const currentPage = PAGE_INFO.find((page) =>
        page.exact
            ? location.pathname === page.path
            : location.pathname === page.path ||
              location.pathname.startsWith(`${page.path}/`)
    ) || {
        title: "AlertMesh",
        description: "API monitoring and incident management."
    };

    const fetchNotifications = useCallback(async () => {
        try {
            const [notificationsResponse, unreadResponse] =
                await Promise.all([
                    api.get("/notifications?limit=8&offset=0"),
                    api.get("/notifications/unread-count")
                ]);

            setNotifications(
                notificationsResponse.data.notifications || []
            );

            const count =
                unreadResponse.data.unreadCount ??
                unreadResponse.data.unread_count ??
                unreadResponse.data.count ??
                0;

            setUnreadCount(Number(count));
            setError("");
        } catch (err) {
            console.error("Unable to fetch notifications:", err);
        }
    }, []);

    useEffect(() => {
        fetchNotifications();

        const interval = setInterval(() => {
            fetchNotifications();
        }, 30000);

        return () => clearInterval(interval);
    }, [fetchNotifications]);

    useEffect(() => {
        const handleOutsideClick = (event) => {
            if (
                dropdownRef.current &&
                !dropdownRef.current.contains(event.target)
            ) {
                setIsOpen(false);
            }
        };

        document.addEventListener("mousedown", handleOutsideClick);

        return () => {
            document.removeEventListener(
                "mousedown",
                handleOutsideClick
            );
        };
    }, []);

    useEffect(() => {
        setIsOpen(false);
    }, [location.pathname]);

    const toggleNotifications = async () => {
        const nextState = !isOpen;

        setIsOpen(nextState);

        if (nextState) {
            setLoading(true);
            await fetchNotifications();
            setLoading(false);
        }
    };

    const handleNotificationClick = async (notification) => {
        try {
            if (!notification.read_at) {
                await api.patch(
                    `/notifications/${notification.id}/read`
                );

                setNotifications((previous) =>
                    previous.map((item) =>
                        item.id === notification.id
                            ? {
                                ...item,
                                read_at: new Date().toISOString()
                            }
                            : item
                    )
                );

                setUnreadCount((previous) =>
                    Math.max(0, previous - 1)
                );
            }

            setIsOpen(false);

            if (notification.incident_id) {
                navigate(`/incidents/${notification.incident_id}`);
            }
        } catch (err) {
            console.error("Unable to mark notification as read:", err);
            setError("Unable to update notification.");
        }
    };

    const handleMarkAllRead = async () => {
        try {
            setMarkingAll(true);

            await api.patch("/notifications/read-all");

            const now = new Date().toISOString();

            setNotifications((previous) =>
                previous.map((item) => ({
                    ...item,
                    read_at: item.read_at || now
                }))
            );

            setUnreadCount(0);
            setError("");
        } catch (err) {
            console.error("Unable to mark all notifications as read:", err);
            setError("Unable to mark all notifications as read.");
        } finally {
            setMarkingAll(false);
        }
    };

    const getNotificationIcon = (title = "") => {
        const normalizedTitle = title.toLowerCase();

        if (normalizedTitle.includes("recovered")) {
            return <CheckCircle2 size={18} />;
        }

        return <AlertTriangle size={18} />;
    };

    const initials = (user?.name || "User")
        .split(" ")
        .map((part) => part[0])
        .slice(0, 2)
        .join("")
        .toUpperCase();

    return (
        <header className="app-navbar">
            <div className="navbar-page-info">
                <div className="navbar-breadcrumb">
                    <span>ALERTMESH</span>
                    <ChevronRight size={13} />
                    <span className="navbar-breadcrumb-current">
                        {currentPage.title}
                    </span>
                </div>

                <h2>{currentPage.title}</h2>
                <p>{currentPage.description}</p>
            </div>

            <div className="navbar-actions">
                <div className="notification-wrapper" ref={dropdownRef}>
                    <button
                        type="button"
                        className="navbar-icon-button notification-trigger"
                        aria-label={`Notifications${
                            unreadCount > 0
                                ? `, ${unreadCount} unread`
                                : ""
                        }`}
                        aria-expanded={isOpen}
                        onClick={toggleNotifications}
                    >
                        <Bell size={19} />

                        {unreadCount > 0 && (
                            <span className="notification-count">
                                {unreadCount > 99 ? "99+" : unreadCount}
                            </span>
                        )}
                    </button>

                    {isOpen && (
                        <div className="notification-dropdown">
                            <div className="notification-header">
                                <div>
                                    <h3>Notifications</h3>
                                    <span>
                                        {unreadCount} unread
                                    </span>
                                </div>

                                {unreadCount > 0 && (
                                    <button
                                        type="button"
                                        className="mark-all-button"
                                        onClick={handleMarkAllRead}
                                        disabled={markingAll}
                                    >
                                        {markingAll ? (
                                            <LoaderCircle
                                                size={14}
                                                className="notification-spinner"
                                            />
                                        ) : (
                                            <CheckCheck size={14} />
                                        )}

                                        Mark all read
                                    </button>
                                )}
                            </div>

                            {error && (
                                <div className="notification-error">
                                    {error}
                                </div>
                            )}

                            <div className="notification-list">
                                {loading ? (
                                    <div className="notification-state">
                                        <LoaderCircle
                                            size={22}
                                            className="notification-spinner"
                                        />
                                        <span>Loading notifications...</span>
                                    </div>
                                ) : notifications.length === 0 ? (
                                    <div className="notification-state">
                                        <Bell size={25} />
                                        <strong>You're all caught up</strong>
                                        <span>
                                            New notifications will appear here.
                                        </span>
                                    </div>
                                ) : (
                                    notifications.map((notification) => (
                                        <button
                                            type="button"
                                            key={notification.id}
                                            className={`notification-item ${
                                                notification.read_at
                                                    ? "is-read"
                                                    : "is-unread"
                                            }`}
                                            onClick={() =>
                                                handleNotificationClick(
                                                    notification
                                                )
                                            }
                                        >
                                            <div className="notification-item-icon">
                                                {getNotificationIcon(
                                                    notification.title
                                                )}
                                            </div>

                                            <div className="notification-item-content">
                                                <strong>
                                                    {notification.title}
                                                </strong>

                                                <p>
                                                    {notification.message}
                                                </p>

                                                <span className="notification-time">
                                                    <Clock3 size={12} />
                                                    {formatNotificationDate(
                                                        notification.created_at
                                                    )}
                                                </span>
                                            </div>

                                            {!notification.read_at && (
                                                <span className="notification-unread-dot" />
                                            )}
                                        </button>
                                    ))
                                )}
                            </div>

                            <div className="notification-footer">
                                <button
                                    type="button"
                                    onClick={() => {
                                        setIsOpen(false);
                                        navigate("/incidents");
                                    }}
                                >
                                    View all incidents
                                </button>
                            </div>
                        </div>
                    )}
                </div>

                <div className="navbar-divider" />

                <div className="navbar-user">
                    <div className="navbar-user-avatar">
                        {initials}
                    </div>

                    <div className="navbar-user-details">
                        <strong>{user?.name || "User"}</strong>
                        <span>{user?.email || ""}</span>
                    </div>
                </div>
            </div>
        </header>
    );
};

export default Navbar;
