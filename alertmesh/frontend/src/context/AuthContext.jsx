
import {
    createContext,
    useContext,
    useEffect,
    useState
} from "react";

import api from "../services/api";
import {
    endSession,
    getAccessToken,
    getSession,
    refreshSession,
    signIn,
    signOut
} from "../services/session";

// The API allows 10 refreshes per minute.
const RETRY_DELAY_MS = 10000;

const AuthContext = createContext(null);

export const AuthProvider = ({ children }) => {
    const [user, setUser] = useState(null);
    const [loading, setLoading] = useState(true);
    // True while the session cannot be restored because the API does not answer.
    const [reconnecting, setReconnecting] = useState(false);

    useEffect(() => {
        let active = true;
        let retryTimer;
        const startedIn = getSession();

        const restoreSession = async () => {
            try {
                if (!getAccessToken()) await refreshSession();

                const response = await api.get("/auth/me");

                // The user may have signed out or in since then.
                if (active && getSession() === startedIn) {
                    setUser(response.data.user);
                }
            } catch (error) {
                if (!active) return;

                if (getSession() === startedIn) {
                    if (error.response?.status !== 401) {
                        setReconnecting(true);
                        retryTimer = setTimeout(restoreSession, RETRY_DELAY_MS);
                        return;
                    }

                    endSession();
                }
            }

            if (active) {
                setReconnecting(false);
                setLoading(false);
            }
        };

        restoreSession();

        const handleExpired = () => setUser(null);

        window.addEventListener("auth:expired", handleExpired);

        return () => {
            active = false;
            clearTimeout(retryTimer);
            window.removeEventListener("auth:expired", handleExpired);
        };
    }, []);

    const login = async (email, password) => {
        const signedInUser = await signIn(email, password);

        setUser(signedInUser);
        setReconnecting(false);
        setLoading(false);

        return signedInUser;
    };

    const register = async (name, email, password) => {
        const response = await api.post("/auth/register", {
            name,
            email,
            password
        });

        return response.data;
    };

    const logout = async () => {
        try {
            await signOut();
        } finally {
            setUser(null);
        }
    };

    return (
        <AuthContext.Provider
            value={{
                user,
                loading,
                reconnecting,
                login,
                register,
                logout,
                isAuthenticated: Boolean(user)
            }}
        >
            {children}
        </AuthContext.Provider>
    );
};

export const useAuth = () => {
    const context = useContext(AuthContext);

    if (!context) {
        throw new Error("useAuth must be used inside AuthProvider");
    }

    return context;
};
