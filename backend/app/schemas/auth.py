from datetime import datetime
from pydantic import BaseModel, ConfigDict, EmailStr, Field


class CamelModel(BaseModel):
    model_config = ConfigDict(populate_by_name=True, from_attributes=True)


class CustomerRegisterRequest(CamelModel):
    first_name: str = Field(..., alias="firstName", min_length=1, max_length=100)
    last_name: str = Field(..., alias="lastName", min_length=1, max_length=100)
    email: EmailStr
    password: str = Field(..., min_length=1, max_length=128)


class LoginRequest(CamelModel):
    email: EmailStr
    password: str = Field(..., min_length=1, max_length=128)


class CustomerProfileUpdateRequest(CamelModel):
    first_name: str = Field(..., alias="firstName", min_length=1, max_length=100)
    last_name: str = Field(..., alias="lastName", min_length=1, max_length=100)
    phone: str | None = Field(default=None, max_length=40)


class ChangePasswordRequest(CamelModel):
    current_password: str = Field(
        ..., alias="currentPassword", min_length=1, max_length=128
    )
    new_password: str = Field(..., alias="newPassword", min_length=1, max_length=128)


class CustomerUserResponse(CamelModel):
    id: str
    email: str
    full_name: str = Field(..., alias="fullName")
    phone: str | None = None
    avatar_url: str | None = Field(default=None, alias="avatarUrl")
    user_type: str = Field(..., alias="userType")
    status: str
    email_verified_at: datetime | None = Field(default=None, alias="emailVerifiedAt")
    created_at: datetime = Field(..., alias="createdAt")
    last_login_at: datetime | None = Field(default=None, alias="lastLoginAt")


class CustomerSessionResponse(CamelModel):
    user: CustomerUserResponse


class ForgotPasswordRequest(CamelModel):
    email: EmailStr


class ForgotPasswordResponse(CamelModel):
    ok: bool = True
    message: str
    dev_token: str | None = Field(default=None, alias="devToken")


class ResetPasswordRequest(CamelModel):
    token: str = Field(..., min_length=10, max_length=256)
    new_password: str = Field(..., alias="newPassword", min_length=1, max_length=128)


class VerifyEmailRequest(CamelModel):
    token: str = Field(..., min_length=10, max_length=256)


class CsrfTokenResponse(CamelModel):
    csrf_token: str = Field(..., alias="csrfToken")


class StaffMfaChallengeResponse(CamelModel):
    mfa_required: bool = Field(True, alias="mfaRequired")
    mfa_setup_required: bool = Field(..., alias="mfaSetupRequired")
    challenge_token: str = Field(..., alias="challengeToken")
    otpauth_uri: str | None = Field(default=None, alias="otpauthUri")
    staff_email: str = Field(..., alias="staffEmail")


class StaffMfaVerifyRequest(CamelModel):
    challenge_token: str = Field(..., alias="challengeToken", min_length=10)
    code: str = Field(..., min_length=6, max_length=12)


class StaffUserResponse(CamelModel):
    id: str
    email: str
    full_name: str = Field(..., alias="fullName")
    phone: str | None = None
    user_type: str = Field(..., alias="userType")
    staff_role: str = Field(..., alias="staffRole")
    status: str
    mfa_enabled: bool = Field(..., alias="mfaEnabled")
    permissions: list[str]
    created_at: datetime = Field(..., alias="createdAt")
    last_login_at: datetime | None = Field(default=None, alias="lastLoginAt")


class StaffSessionResponse(CamelModel):
    user: StaffUserResponse
    role: str
    mfa_verified: bool = Field(True, alias="mfaVerified")
    permissions: list[str]


class MessageResponse(CamelModel):
    ok: bool = True
    message: str
