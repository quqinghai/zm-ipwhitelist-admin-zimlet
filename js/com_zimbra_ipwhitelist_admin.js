/**
 * IP Whitelist Admin Zimlet for Zimbra Admin Console
 * Adds "Disable IP Whitelist" action to account right-click menu
 * Sets ipwhitelist_enabled to false instead of removing IPs
 */

if (ZaSettings && ZaSettings.EnabledZimlet["com_zimbra_ipwhitelist_admin"]) {

ZaAccountClearIpWhitelist = function() {}

ZaAccountClearIpWhitelist.CLEAR_IPWL = 9001; // Custom operation ID

ZaAccountClearIpWhitelist.initExtraPopupButton = function() {
    this._popupOperations[ZaAccountClearIpWhitelist.CLEAR_IPWL] = new ZaOperation(
        ZaAccountClearIpWhitelist.CLEAR_IPWL,
        "Disable IP Whitelist",
        "Disable IP whitelist for selected account (sets enabled=false)",
        "Configure",
        "Configure",
        new AjxListener(this, ZaAccountClearIpWhitelist._clearIpWhitelistListener)
    );
};

// Register popup button across all account-related controllers
if (ZaController.initPopupMenuMethods["ZaAccountListController"]) {
    ZaController.initPopupMenuMethods["ZaAccountListController"].push(ZaAccountClearIpWhitelist.initExtraPopupButton);
}
if (ZaController.initPopupMenuMethods["ZaSearchListController"]) {
    ZaController.initPopupMenuMethods["ZaSearchListController"].push(ZaAccountClearIpWhitelist.initExtraPopupButton);
}
if (ZaController.initPopupMenuMethods["ZaAccountViewController"]) {
    ZaController.initPopupMenuMethods["ZaAccountViewController"].push(ZaAccountClearIpWhitelist.initExtraPopupButton);
}
if (ZaController.initPopupMenuMethods["ZaDLController"]) {
    ZaController.initPopupMenuMethods["ZaDLController"].push(ZaAccountClearIpWhitelist.initExtraPopupButton);
}
if (ZaController.initPopupMenuMethods["ZaResourceController"]) {
    ZaController.initPopupMenuMethods["ZaResourceController"].push(ZaAccountClearIpWhitelist.initExtraPopupButton);
}

/**
 * Handle the clear IP whitelist action
 */
ZaAccountClearIpWhitelist._clearIpWhitelistListener = function(ev) {
    try {
        var account = null;
        if (this instanceof ZaAccountListController || this instanceof ZaSearchListController) {
            var accounts = this._contentView.getSelection();
            if (!accounts || accounts.length <= 0) return;
            account = accounts[0];
        } else if (this instanceof ZaAccountViewController || this instanceof ZaDLController || this instanceof ZaResourceController) {
            account = this._currentObject;
        } else {
            return;
        }

        if (!account) return;

        var acctName = account.name || (account.attrs && account.attrs[ZaAccount.A_name]) || account.email;
        if (!acctName) {
            if (this._handleException) {
                this._handleException(new Error("Cannot determine account name"), "ZaAccountClearIpWhitelist._clearIpWhitelistListener", null, false);
            }
            return;
        }

        // Execute directly
        ZaAccountClearIpWhitelist._doClearIpWhitelist.call(this, account, acctName);

    } catch (ex) {
        if (this._handleException) {
            this._handleException(ex, "ZaAccountClearIpWhitelist._clearIpWhitelistListener", null, false);
        }
    }
};

/**
 * Execute the SOAP call to disable IP whitelist (set enabled=false)
 */
ZaAccountClearIpWhitelist._doClearIpWhitelist = function(account, acctName) {
    var controller = ZaApp.getInstance().getCurrentController();
    var acctId = account.id;

    // First, get the account's current zimbraZimletUserProperties
    var getSoapDoc = AjxSoapDoc.create("GetAccountRequest", ZaZimbraAdmin.URN, null);

    if (acctId) {
        var getAcct = getSoapDoc.set("account", acctId);
        getAcct.setAttribute("by", "id");
    } else {
        var getAcct = getSoapDoc.set("account", acctName);
        getAcct.setAttribute("by", "name");
    }

    var getParams = { soapDoc: getSoapDoc };
    var getReqParams = {
        controller: controller,
        busyMsg: "Reading IP whitelist settings for " + acctName + "..."
    };

    var self = this;

    try {
        var getResp = ZaRequestMgr.invoke(getParams, getReqParams).Body.GetAccountResponse;

        // Extract zimbraZimletUserProperties from response
        var zimletProps = [];
        if (getResp && getResp.account && getResp.account[0] && getResp.account[0].a) {
            var attrs = getResp.account[0].a;
            if (attrs instanceof Array) {
                for (var j = 0; j < attrs.length; j++) {
                    if (attrs[j].n === "zimbraZimletUserProperties" && attrs[j]._content) {
                        zimletProps.push(attrs[j]._content);
                    }
                }
            } else if (attrs.n === "zimbraZimletUserProperties" && attrs._content) {
                zimletProps.push(attrs._content);
            }
        }

        // Find the current ipwhitelist_enabled:true entry to remove
        var enabledPattern = "com_zimbra_ipwhitelist:ipwhitelist_enabled:";
        var enabledEntryToRemove = null;
        for (var i = 0; i < zimletProps.length; i++) {
            if (zimletProps[i] === "com_zimbra_ipwhitelist:ipwhitelist_enabled:true") {
                enabledEntryToRemove = zimletProps[i];
                break; // Found the specific "true" entry
            }
        }

        if (!enabledEntryToRemove) {
            // Already disabled or not set
            controller.popupMsgDialog("IP whitelist is already disabled for " + acctName);
            return;
        }

        // Build ModifyAccountRequest to:
        // 1. Remove the old enabled=true entry
        // 2. Add new enabled=false entry
        var soapDoc = AjxSoapDoc.create("ModifyAccountRequest", ZaZimbraAdmin.URN, null);
        if (acctId) {
            soapDoc.set("id", acctId);
        } else {
            soapDoc.set("name", acctName);
        }

        // Remove old enabled entry
        var removeNode = soapDoc.set("a", enabledEntryToRemove);
        removeNode.setAttribute("n", "-zimbraZimletUserProperties");

        // Add new disabled entry
        var addNode = soapDoc.set("a", "com_zimbra_ipwhitelist:ipwhitelist_enabled:false");
        addNode.setAttribute("n", "+zimbraZimletUserProperties");

        var modParams = { soapDoc: soapDoc };
        var modReqParams = {
            controller: controller,
            busyMsg: "Disabling IP whitelist for " + acctName + "..."
        };

        var resp = ZaRequestMgr.invoke(modParams, modReqParams).Body.ModifyAccountResponse;

        // Refresh the account view if possible
        if (account.reload) {
            account.reload();
        }

        controller.popupMsgDialog("IP whitelist disabled for " + acctName);

    } catch (ex) {
        controller.popupErrorDialog("Failed to disable IP whitelist for " + acctName + ": " + ex.message);
        if (self._handleException) {
            self._handleException(ex, "ZaAccountClearIpWhitelist._doClearIpWhitelist", null, false);
        }
    }
};

/**
 * Enable/disable the clear IP whitelist button based on selection
 */
ZaAccountClearIpWhitelist.changeActionsStateMethod = function() {
    var cnt, item;
    if (this instanceof ZaAccountListController || this instanceof ZaSearchListController) {
        item = this._contentView.getSelection()[0];
        cnt = this._contentView.getSelectionCount();
    } else if (this instanceof ZaAccountViewController || this instanceof ZaDLController || this instanceof ZaResourceController) {
        item = this._currentObject;
        cnt = 1;
    } else {
        return;
    }

    // Only enable when exactly one account/resource is selected
    if (cnt === 1 && item) {
        if (this._popupOperations[ZaAccountClearIpWhitelist.CLEAR_IPWL]) {
            this._popupOperations[ZaAccountClearIpWhitelist.CLEAR_IPWL].enabled = true;
        }
    } else {
        if (this._popupOperations[ZaAccountClearIpWhitelist.CLEAR_IPWL]) {
            this._popupOperations[ZaAccountClearIpWhitelist.CLEAR_IPWL].enabled = false;
        }
    }
};

// Register state change handlers
if (ZaController.changeActionsStateMethods["ZaAccountListController"]) {
    ZaController.changeActionsStateMethods["ZaAccountListController"].push(ZaAccountClearIpWhitelist.changeActionsStateMethod);
}
if (ZaController.changeActionsStateMethods["ZaSearchListController"]) {
    ZaController.changeActionsStateMethods["ZaSearchListController"].push(ZaAccountClearIpWhitelist.changeActionsStateMethod);
}
if (ZaController.changeActionsStateMethods["ZaAccountViewController"]) {
    ZaController.changeActionsStateMethods["ZaAccountViewController"].push(ZaAccountClearIpWhitelist.changeActionsStateMethod);
}
if (ZaController.changeActionsStateMethods["ZaDLController"]) {
    ZaController.changeActionsStateMethods["ZaDLController"].push(ZaAccountClearIpWhitelist.changeActionsStateMethod);
}
if (ZaController.changeActionsStateMethods["ZaResourceController"]) {
    ZaController.changeActionsStateMethods["ZaResourceController"].push(ZaAccountClearIpWhitelist.changeActionsStateMethod);
}

}
