require("dotenv").config();

const { sendEmail } = require("../src/services/email.service");

async function testEmail() {
    try {
        await sendEmail({
            to: process.env.SMTP_USER,
            subject: "AlertMesh SMTP Test",
            text: "Success! AlertMesh can now send emails through Gmail SMTP."
        });

        console.log("Email sent successfully!");
    } catch (error) {
        console.error("Email test failed:", error.message);
        process.exitCode = 1;
    }
}

testEmail();