// Vehicle data transfer app module: the drive record list and the phone transfer settings.
//
// Contract ids (names only), read from the stock vdt app (its _contextTable, _messageTable and event senders):
//   vdt  DriveFileList      payload { FileList { Log_Count, DriverId, DriverName, Driver_Files: [{ DrvLogNum, DrvNickName, DriverTimeStamp, Protected_Status }] } }
//                           DriverTimeStamp is epoch seconds; Protected_Status "true" is locked; the stock text lookup needs DrvNickName set (UNKNOWN)
//   vdt  activateDeactivate payload { recordingStatus }   MANUAL_RECORDING_ENABLE | MANUAL_RECORDING_DISABLE | FILE_WRITE_COMPLETE | FILE_WRITE_INPROGRESS
//   vdt  EOLConfig          payload { Type, Value }       Type EOL_DRIVECHART_DISPLAY | EOL_MYDOCTOR_DISPLAY
//   vdt  HVD_Setting        payload { VDT_Setting_Type, is_HVDOnOff }   Type HVD_DriveChartDataMD | HVD_MyDoctorDataMD
//   screens  DriveChartDetails (list), PhoneTransferSettings (list), ConfirmClearDriveChartData, ConfirmONPhoneDataTransfer (dialogs)
//   events   SetProtectFilesOnOff { logNumber, onOffValue }   CMU_PROTECT_FILE_ON_REQUEST | CMU_PROTECT_FILE_OFF_REQUEST
//            SelectClearLogData { driverID_logNumber, deleteRequest }   CMU_FILE_DELETE_REQUEST; opens ConfirmClearDriveChartData
//            SelectCDCSetting { onOffValue }   DriveChartDataMD_OFF | DriveChartDataMD_ON
//            SelectStartRecording, SelectStopRecording
//            SelectClearDriveData { driverID_logNumber, deleteRequest }   Delete button of ConfirmClearDriveChartData
//            TurnSettingON                                                Turn On button of ConfirmONPhoneDataTransfer
//   common   Global.Cancel (Cancel of ConfirmClearDriveChartData), Global.GoBack (Back of ConfirmONPhoneDataTransfer)
//   The log number of a row is its DrvLogNum.
// Entry: system SelectDriveRecord (DriveChartDetails) and SelectVehicleTelemetryTransfer (PhoneTransferSettings), both in
// routes.json. state.vdt: recording, driverId, driverName, files (the Driver_Files rows), eol { driveChart, doctor }, transfer { driveChart, doctor }.
//
// after.connect: the stock handlers keep each msg in a page-wide cache and both screens read it when drawn, so all msgs go once per
// page on connect. The file list is also sent again after a protect change. If a stored value is not valid, that msg is not sent.
// R3: the two List2 templates load from their parent screen, state.system.parents.vdt (Applications).
//
// Variants. The stock app hides the transfer row until the EOL setting allows it; the shown side is allowed. The My Doctor
// transfer row is not driven by any control. The ProtectionError and RetryDelete dialogs are not reachable.
// Dialog buttons (ruling R29): every button of the two confirmations closes the dialog. Cancel and Delete of
// ConfirmClearDriveChartData only dismiss: a log is never deleted. Back of ConfirmONPhoneDataTransfer only dismisses. Turn On also
// changes state: it writes transfer.driveChart, as SelectCDCSetting writes it when the transfer is turned off, and echoes HVD_Setting.
// Inert (deep flows, ruling R15): recording start and stop (SelectStartRecording, SelectStopRecording), and the retry and error
// dialogs, which no control opens.
// Rejected: a log number that is not a row, a request id other than the ones above, and a transfer value other than the two above
// leave the state as it was.

var PROT_ON = "CMU_PROTECT_FILE_ON_REQUEST", PROT_OFF = "CMU_PROTECT_FILE_OFF_REQUEST", DELETE = "CMU_FILE_DELETE_REQUEST";

function msg(id, payload) { return { msgType: "msg", msgId: id, uiaId: "vdt", params: { payload: payload } }; }
function num(v) { return typeof v === "number" && isFinite(v); }
function files(c) {
  return Array.isArray(c.files) && c.files.every(function (f) {
    return f && num(f.DrvLogNum) && typeof f.DrvNickName === "string" && num(f.DriverTimeStamp) && (f.Protected_Status === "true" || f.Protected_Status === "false");
  });
}
function list(c) {
  return msg("DriveFileList", { FileList: { Log_Count: c.files.length, DriverId: c.driverId, DriverName: c.driverName, Driver_Files: c.files.map(function (f) { return Object.assign({}, f); }) } });
}
function row(c, n) { return files(c) && c.files.filter(function (f) { return f.DrvLogNum === n; })[0] || null; }
function hvd(type, on) { return msg("HVD_Setting", { VDT_Setting_Type: type, is_HVDOnOff: on }); }

module.exports = {
  events: {
    SetProtectFilesOnOff: function (s, p) {
      var c = s.vdt, f = p && p.onOffValue && (p.onOffValue === PROT_ON || p.onOffValue === PROT_OFF) && row(c, p.logNumber);
      if (!f) return {};
      f.Protected_Status = p.onOffValue === PROT_ON ? "true" : "false";
      return { frames: [list(c)] };
    },
    SelectClearLogData: function (s, p) {
      return p && p.deleteRequest === DELETE && row(s.vdt, p.driverID_logNumber) ? { go: "vdt/ConfirmClearDriveChartData" } : {};
    },
    TurnSettingON: function (s, p, top) {
      if (top !== "vdt/ConfirmONPhoneDataTransfer") return {};
      s.vdt.transfer.driveChart = true;
      return { frames: [hvd("HVD_DriveChartDataMD", true)], go: "back" };
    },
    SelectCDCSetting: function (s, p) {
      var v = p && p.onOffValue;
      if (v === "DriveChartDataMD_ON") return { go: "vdt/ConfirmONPhoneDataTransfer" };
      if (v !== "DriveChartDataMD_OFF") return {};
      s.vdt.transfer.driveChart = false;
      return { frames: [hvd("HVD_DriveChartDataMD", false)] };
    }
  },
  after: {
    connect: function (s) {
      var c = s.vdt, out = [], e = c && c.eol, t = c && c.transfer;
      if (!c) return out;
      if (files(c) && num(c.driverId) && typeof c.driverName === "string") out.push(list(c));
      if (typeof c.recording === "boolean") out.push(msg("activateDeactivate", { recordingStatus: c.recording ? "MANUAL_RECORDING_ENABLE" : "MANUAL_RECORDING_DISABLE" }));
      if (e && typeof e.driveChart === "boolean" && typeof e.doctor === "boolean") {
        out.push(msg("EOLConfig", { Type: "EOL_DRIVECHART_DISPLAY", Value: e.driveChart }), msg("EOLConfig", { Type: "EOL_MYDOCTOR_DISPLAY", Value: e.doctor }));
      }
      if (t && typeof t.driveChart === "boolean" && typeof t.doctor === "boolean") out.push(hvd("HVD_DriveChartDataMD", t.driveChart), hvd("HVD_MyDoctorDataMD", t.doctor));
      return out;
    }
  }
};
