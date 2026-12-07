import { Body, Controller, HttpCode, HttpStatus, Post } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { PERMISSIONS, type PermissionCode } from "@erp/shared-types";
import { uploadSignSchema, type UploadSignInput } from "@erp/validation";
import type { AuthContext } from "../auth/auth-context";
import { CurrentUser } from "../common/decorators";
import { AppException } from "../common/errors";
import { ApiZodBody } from "../common/zod-swagger";
import { ZodPipe } from "../common/zod.pipe";
import { MediaService } from "./media.service";

/** Who may upload what. Empty list = any signed-in user (their own cake reference, review photo, avatar). */
const REQUIRED: Record<UploadSignInput["purpose"], PermissionCode[]> = {
  PRODUCT_IMAGE: [PERMISSIONS.PRODUCTS_UPDATE],
  CATEGORY_IMAGE: [PERMISSIONS.CATEGORIES_MANAGE],
  BANNER: [PERMISSIONS.BANNERS_MANAGE],
  CAKE_OPTION: [PERMISSIONS.CAKE_OPTIONS_MANAGE],
  CAKE_REFERENCE: [],
  REVIEW_IMAGE: [],
  AVATAR: [],
};

@ApiTags("uploads")
@Controller("uploads")
export class UploadsController {
  constructor(private readonly media: MediaService) {}

  @Post("sign")
  @HttpCode(HttpStatus.OK)
  @ApiZodBody(uploadSignSchema)
  sign(@CurrentUser() auth: AuthContext, @Body(new ZodPipe(uploadSignSchema)) body: UploadSignInput) {
    const needed = REQUIRED[body.purpose];
    if (needed.length && !needed.every((p) => auth.permissions.has(p))) throw AppException.forbidden();
    return { data: this.media.sign(body, auth.userId) };
  }
}
