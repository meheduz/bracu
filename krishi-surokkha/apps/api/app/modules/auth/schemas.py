from pydantic import BaseModel, Field


class LoginIn(BaseModel):
    identifier: str = Field(min_length=3, max_length=60, description="Username, or phone number for farmers")
    password: str = Field(min_length=4, max_length=128)


class AreaRef(BaseModel):
    id: int
    level: str
    name_bn: str
    name_en: str


class MeOut(BaseModel):
    id: int
    username: str
    full_name: str
    role: str
    role_name_bn: str
    role_name_en: str
    language: str
    area: AreaRef | None
    permissions: list[str]
    must_change_password: bool


class ChangePasswordIn(BaseModel):
    current_password: str = Field(min_length=1, max_length=128)
    new_password: str = Field(min_length=4, max_length=128)


class PreferencesIn(BaseModel):
    language: str = Field(pattern='^(bn|en)$')
