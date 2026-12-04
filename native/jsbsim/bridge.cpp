// A thin layer between JavaScript and JSBSim, compiled to WebAssembly by
// scripts/build-jsbsim.sh. It exposes one class, `JSBSimBridge`, with just what
// the browser needs: load an aircraft, read and write properties, run steps.
//
// Properties are "bound" once (name -> number) and then read or written by number,
// so the 120 Hz physics loop never searches the property tree by name.

#include <emscripten/bind.h>

#include <memory>
#include <string>
#include <vector>

#include "FGFDMExec.h"
#include "initialization/FGInitialCondition.h"
#include "input_output/FGPropertyManager.h"
#include "models/FGGroundReactions.h"
#include "models/FGLGear.h"

using namespace emscripten;

class JSBSimBridge {
 public:
  // `root` is the folder holding aircraft/, engine/ and systems/ in the virtual file system.
  explicit JSBSimBridge(const std::string& root) {
    JSBSim::FGJSBBase::debug_lvl = 0;  // JSBSim is chatty; keep the browser console clean
    fdm_ = std::make_unique<JSBSim::FGFDMExec>();
    fdm_->SetRootDir(SGPath(root));
    fdm_->SetAircraftPath(SGPath("aircraft"));
    fdm_->SetEnginePath(SGPath("engine"));
    fdm_->SetSystemsPath(SGPath("systems"));
  }

  bool loadModel(const std::string& model) {
    try {
      return fdm_->LoadModel(model);
    } catch (...) {
      return false;
    }
  }

  void setDt(double dt) { fdm_->Setdt(dt); }

  // Returns a handle for a property, creating it if needed. -1 if the name is invalid.
  int bind(const std::string& name) {
    SGPropertyNode* node = fdm_->GetPropertyManager()->GetNode(name, true);
    if (!node) return -1;
    nodes_.push_back(node);
    return static_cast<int>(nodes_.size()) - 1;
  }

  double get(int handle) const { return valid(handle) ? nodes_[handle]->getDoubleValue() : 0.0; }

  void set(int handle, double value) {
    if (valid(handle)) nodes_[handle]->setDoubleValue(value);
  }

  // Applies the ic/... properties. Call after setting them.
  bool runIC() {
    try {
      return fdm_->RunIC();
    } catch (...) {
      return false;
    }
  }

  // Advances `steps` time steps of dt. Returns false if JSBSim stopped or failed.
  bool run(int steps) {
    try {
      for (int i = 0; i < steps; ++i)
        if (!fdm_->Run()) return false;
      return true;
    } catch (...) {
      return false;
    }
  }

  // JSBSim trim modes: 1 = full (in flight), 2 = ground (settle on the wheels).
  bool trim(int mode) {
    try {
      fdm_->DoTrim(mode);
      return true;
    } catch (...) {
      return false;
    }
  }

  int gearCount() const { return fdm_->GetGroundReactions()->GetNumGearUnits(); }

  // Where a wheel or contact point is, in feet from the center of gravity,
  // in body axes (0 = forward, 1 = right, 2 = down).
  double gearBodyLocation(int unit, int axis) const {
    auto gr = fdm_->GetGroundReactions();
    if (unit < 0 || unit >= gr->GetNumGearUnits() || axis < 0 || axis > 2) return 0.0;
    return gr->GetGearUnit(unit)->GetBodyLocation(axis + 1);
  }

  // True for wheels, false for structural contact points (wingtips, tail skid…).
  bool gearIsWheel(int unit) const {
    auto gr = fdm_->GetGroundReactions();
    if (unit < 0 || unit >= gr->GetNumGearUnits()) return false;
    return gr->GetGearUnit(unit)->IsBogey();
  }

  bool gearWow(int unit) const {
    auto gr = fdm_->GetGroundReactions();
    if (unit < 0 || unit >= gr->GetNumGearUnits()) return false;
    return gr->GetGearUnit(unit)->GetWOW();
  }

 private:
  bool valid(int handle) const { return handle >= 0 && handle < static_cast<int>(nodes_.size()); }

  std::unique_ptr<JSBSim::FGFDMExec> fdm_;
  std::vector<SGPropertyNode*> nodes_;
};

EMSCRIPTEN_BINDINGS(jsbsim_bridge) {
  class_<JSBSimBridge>("JSBSimBridge")
      .constructor<std::string>()
      .function("loadModel", &JSBSimBridge::loadModel)
      .function("setDt", &JSBSimBridge::setDt)
      .function("bind", &JSBSimBridge::bind)
      .function("get", &JSBSimBridge::get)
      .function("set", &JSBSimBridge::set)
      .function("runIC", &JSBSimBridge::runIC)
      .function("run", &JSBSimBridge::run)
      .function("trim", &JSBSimBridge::trim)
      .function("gearCount", &JSBSimBridge::gearCount)
      .function("gearBodyLocation", &JSBSimBridge::gearBodyLocation)
      .function("gearIsWheel", &JSBSimBridge::gearIsWheel)
      .function("gearWow", &JSBSimBridge::gearWow);
}
