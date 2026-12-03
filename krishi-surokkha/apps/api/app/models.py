"""Import every model so Alembic and create_all see the full metadata."""
from app.modules.auth.models import AuditLog, Permission, RefreshToken, Role, RolePermission, User  # noqa: F401
from app.modules.care import models as _care  # noqa: F401,E402
from app.modules.climate import models as _climate  # noqa: F401,E402
from app.modules.clinic import models as _clinic  # noqa: F401,E402
from app.modules.crops.models import Crop, CropVariety, GrowthStage  # noqa: F401
from app.modules.farmers.models import Farmer, Field  # noqa: F401
from app.modules.geo.models import Area, Village  # noqa: F401
from app.modules.iot import models as _iot  # noqa: F401,E402
from app.modules.ivr import models as _ivr  # noqa: F401,E402
