
import {
    UserRound,
    ShieldCheck,
    Bell,
    Mail,
    Smartphone,
    LockKeyhole,
    Info
} from "lucide-react";

import { useAuth } from "../context/AuthContext";
import Sidebar from "../components/layout/Sidebar";
import Navbar from "../components/layout/Navbar";

import "./Dashboard.css";
import "./Settings.css";

const Settings = () => {
    const { user } = useAuth();

    const initials = (user?.name || "User")
        .split(" ")
        .map((part) => part[0])
        .slice(0, 2)
        .join("")
        .toUpperCase();

    return (
        <div className="dashboard-layout">
            <Sidebar />

            <main className="dashboard-main">
                <Navbar />

                <div className="dashboard-content settings-page">
                    <section className="settings-heading">
                        <div>
                            <span className="dashboard-eyebrow">
                                PREFERENCES & CONFIGURATION
                            </span>

                            <h1>Settings</h1>

                            <p>
                                Manage your account and review your AlertMesh configuration.
                            </p>
                        </div>
                    </section>

                    <section className="settings-profile-card">
                        <div className="settings-profile-avatar">
                            {initials}
                        </div>

                        <div className="settings-profile-info">
                            <h2>{user?.name || "User"}</h2>
                            <p>{user?.email || "Email unavailable"}</p>

                            <span className="settings-account-badge">
                                <ShieldCheck size={13} />
                                Authenticated account
                            </span>
                        </div>
                    </section>

                    <section className="settings-section">
                        <div className="settings-section-heading">
                            <div className="settings-section-icon blue">
                                <UserRound size={19} />
                            </div>

                            <div>
                                <h3>Account information</h3>
                                <p>Your registered AlertMesh account details.</p>
                            </div>
                        </div>

                        <div className="settings-fields">
                            <div className="settings-field">
                                <label>Full name</label>
                                <div>{user?.name || "Not available"}</div>
                            </div>

                            <div className="settings-field">
                                <label>Email address</label>
                                <div>{user?.email || "Not available"}</div>
                            </div>

                            <div className="settings-field">
                                <label>Account ID</label>
                                <div className="settings-monospace">
                                    {user?.id || "Not available"}
                                </div>
                            </div>
                        </div>
                    </section>

                    <section className="settings-section">
                        <div className="settings-section-heading">
                            <div className="settings-section-icon green">
                                <LockKeyhole size={19} />
                            </div>

                            <div>
                                <h3>Security</h3>
                                <p>How AlertMesh protects your account.</p>
                            </div>
                        </div>

                        <div className="settings-option">
                            <div className="settings-option-icon">
                                <ShieldCheck size={19} />
                            </div>

                            <div className="settings-option-content">
                                <strong>Session authentication</strong>
                                <span>
                                    Access tokens and HTTP-only refresh cookies are used for authentication.
                                </span>
                            </div>

                            <span className="settings-status-pill">
                                Enabled
                            </span>
                        </div>

                        <div className="settings-option">
                            <div className="settings-option-icon">
                                <LockKeyhole size={19} />
                            </div>

                            <div className="settings-option-content">
                                <strong>Password protection</strong>
                                <span>
                                    Passwords are securely hashed before being stored.
                                </span>
                            </div>

                            <span className="settings-status-pill">
                                Enabled
                            </span>
                        </div>
                    </section>

                    <section className="settings-section">
                        <div className="settings-section-heading">
                            <div className="settings-section-icon purple">
                                <Bell size={19} />
                            </div>

                            <div>
                                <h3>Notifications</h3>
                                <p>Notification channels currently supported by AlertMesh.</p>
                            </div>
                        </div>

                        <div className="settings-option">
                            <div className="settings-option-icon">
                                <Mail size={19} />
                            </div>

                            <div className="settings-option-content">
                                <strong>Email notifications</strong>
                                <span>
                                    Incident creation and recovery notifications can be delivered through email.
                                </span>
                            </div>

                            <span className="settings-status-pill">
                                Available
                            </span>
                        </div>

                        <div className="settings-option">
                            <div className="settings-option-icon">
                                <Smartphone size={19} />
                            </div>

                            <div className="settings-option-content">
                                <strong>In-app notifications</strong>
                                <span>
                                    Incident updates appear in the AlertMesh notification center.
                                </span>
                            </div>

                            <span className="settings-status-pill">
                                Available
                            </span>
                        </div>

                        <div className="settings-info-note">
                            <Info size={16} />
                            Individual notification preferences will be configurable in a future update.
                        </div>
                    </section>

                    <div className="settings-footer">
                        AlertMesh account settings
                        <span>•</span>
                        Dark navy interface
                    </div>
                </div>
            </main>
        </div>
    );
};

export default Settings;