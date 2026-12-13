// Eligibility is checked *after* auth and file ACL checks on every HEAD and GET.
// The edge may keep an original for 60 s but cannot release bytes without a new HEAD.
export function edgeEligibility(res,file) {
  if (process.env.DATATREE_PUBLIC_MEDIA_EDGE==="1" && file.visibility==="public" &&
      /^(?:image\/(?:png|jpeg|webp|gif|avif)|video\/(?:mp4|webm))$/.test(file.mime_type) &&
      /^[0-9a-f-]{36}$/.test(file.stored_name)) {
    res.set("X-DataTree-Edge","public-original");
  }
}
