import type { RoutePath } from "./nav-items"
import { useAtomValue } from "jotai"
import { useLocation } from "react-router"
import { badgeCc, keyboard, world } from "@/components/icons/animated/defs"
import {
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
} from "@/components/ui/base-ui/sidebar"
import { configAtom } from "@/utils/atoms/config"
import { isShown } from "@/utils/features"
import { i18n } from "@/utils/i18n"
import { getPageTitleKey, getRouteFeature } from "./nav-items"
import { isAt, NavLinkItem } from "./nav-link-item"

export function ReadAndTranslateNav() {
  const { pathname } = useLocation()
  const config = useAtomValue(configAtom)
  const shows = (path: RoutePath) => isShown(config, getRouteFeature(path))

  return (
    <SidebarGroup>
      <SidebarGroupLabel>{i18n.t("options.sidebar.readAndTranslate")}</SidebarGroupLabel>
      <SidebarGroupContent>
        <SidebarMenu>
          <NavLinkItem
            to="/page-translation"
            icon={world}
            label={i18n.t(getPageTitleKey("/page-translation"))}
            isActive={isAt(pathname, "/page-translation")}
          />
          {shows("/video-subtitles") && (
            <NavLinkItem
              to="/video-subtitles"
              icon={badgeCc}
              label={i18n.t(getPageTitleKey("/video-subtitles"))}
              isActive={isAt(pathname, "/video-subtitles")}
            />
          )}
          {shows("/input-translation") && (
            <NavLinkItem
              to="/input-translation"
              icon={keyboard}
              label={i18n.t(getPageTitleKey("/input-translation"))}
              isActive={isAt(pathname, "/input-translation")}
            />
          )}
        </SidebarMenu>
      </SidebarGroupContent>
    </SidebarGroup>
  )
}
