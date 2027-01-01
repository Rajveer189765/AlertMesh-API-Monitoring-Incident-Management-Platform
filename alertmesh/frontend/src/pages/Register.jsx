
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Activity } from "lucide-react";
import { useAuth } from "../context/AuthContext";

const Register = () => {
    const { register } = useAuth();
    const navigate = useNavigate();

    const [name, setName] = useState("");
    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [error, setError] = useState("");
    const [submitting, setSubmitting] = useState(false);

    const handleSubmit = async (e) => {
        e.preventDefault();
        setError("");
        setSubmitting(true);

        try {
            await register(name, email, password);
            navigate("/login", {
                replace: true,
                state: { message: "Account created successfully. Please sign in." }
            });
        } catch (err) {
            const validationErrors = err.response?.data?.errors;

            setError(
                validationErrors?.map((item) => item.message).join(", ") ||
                err.response?.data?.message ||
                "Unable to create account."
            );
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <main className="auth-page">
            <div className="auth-brand">
                <div className="brand-icon">
                    <Activity size={25} />
                </div>
                <span>AlertMesh</span>
            </div>

            <section className="auth-card">
                <div className="auth-heading">
                    <span className="eyebrow">GET STARTED</span>
                    <h1>Create your account</h1>
                    <p>Start monitoring your APIs with AlertMesh.</p>
                </div>

                {error && (
                    <div className="error-message">{error}</div>
                )}

                <form onSubmit={handleSubmit}>
                    {/* Full name */}
                    <div className="form-group">
                        <label htmlFor="name">Full name</label>
                        <input
                            id="name"
                            type="text"
                            placeholder="Your name"
                            value={name}
                            onChange={(e) => setName(e.target.value)}
                            required
                        />
                    </div>

                    {/* Email */}
                    <div className="form-group">
                        <label htmlFor="email">Email address</label>
                        <input
                            id="email"
                            type="email"
                            placeholder="you@example.com"
                            value={email}
                            onChange={(e) => setEmail(e.target.value)}
                            required
                        />
                    </div>

                    {/* Password */}
                    <div className="form-group">
                        <label htmlFor="password">Password</label>
                        <input
                            id="password"
                            type="password"
                            placeholder="Create a password"
                            aria-describedby="password-requirements"
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            required
                        />

                        <p className="password-hint">
                            Password must contain:
                        </p>

                        <ul id="password-requirements" className="password-requirements">
                            <li>At least 8 characters</li>
                            <li>
                                At most 72 bytes: 72 basic letters, digits and
                                symbols, fewer with accents or emoji
                            </li>
                            <li>One uppercase letter (A-Z)</li>
                            <li>One lowercase letter (a-z)</li>
                            <li>One number (0-9)</li>
                            <li>One special character (@, #, $, etc.)</li>
                        </ul>
                    </div>

                    <button
                        type="submit"
                        className="primary-button"
                        disabled={submitting}
                    >
                        {submitting ? "Creating account..." : "Create account"}
                    </button>
                </form>

                <p className="auth-footer">
                    Already have an account?
                    <Link to="/login"> Sign in</Link>
                </p>
            </section>

            <p className="auth-bottom">
                AlertMesh · API Monitoring and Incident Management
            </p>
        </main>
    );
};

export default Register;
