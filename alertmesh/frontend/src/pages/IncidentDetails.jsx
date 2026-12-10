
import { Link } from "react-router-dom";
import { ArrowLeft, AlertTriangle } from "lucide-react";

const IncidentDetails = () => {
    return (
        <div style={{
            minHeight: "100vh",
            background: "#0b1120",
            color: "#e5e7eb",
            padding: "40px"
        }}>
            <Link
                to="/incidents"
                style={{
                    color: "#60a5fa",
                    textDecoration: "none",
                    display: "inline-flex",
                    alignItems: "center",
                    gap: "8px"
                }}
            >
                <ArrowLeft size={17} />
                Back to incidents
            </Link>

            <div style={{ marginTop: "50px" }}>
                <AlertTriangle size={35} color="#fbbf24" />
                <h1>Incident Details</h1>
                <p style={{ color: "#94a3b8" }}>
                    Incident details page is under development.
                </p>
            </div>
        </div>
    );
};

export default IncidentDetails;
