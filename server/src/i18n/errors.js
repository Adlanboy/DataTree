import { englishFieldError } from "./fields.js";
import account from "./account.json" with {type:"json"};
import chat from "./chat.json" with {type:"json"};
import files from "./files.json" with {type:"json"};
import social from "./social.json" with {type:"json"};

const translations = new Map(Object.entries({...account,...chat,...files,...social}));

// Only translate known error labels, never successful JSON, moderation reasons,
// arbitrary provider responses, message bodies or interpolation variables.
export function localizeErrors(req,res,next) {
  const json = res.json;
  res.json = function (payload) {
    if (res.statusCode>=400 && typeof payload?.error==="string") {
      const english = translations.get(payload.error) ?? englishFieldError(payload.error);
      if (english) {
        res.vary("Accept-Language");
        if (req.acceptsLanguages("pt-BR","pt","en")==="en") {
          res.set("Content-Language","en");
          return json.call(this,{...payload,error:english});
        }
        res.set("Content-Language","pt-BR");
      }
    }
    return json.call(this,payload);
  };
  next();
}
