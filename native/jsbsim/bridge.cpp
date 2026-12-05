// A thin layer between JavaScript and JSBSim, compiled to WebAssembly by
// scripts/build-jsbsim.sh. It exposes one class, `JSBSimBridge`, with just what
// the browser needs: load an aircraft, read and write properties, run steps.
//
// Properties are "bound" once (name -> number) and then read or written by number,
// so the 120 Hz physics loop never searches the property tree by name.

#include <emscripten/bind.h>

#include <cmath>
#include <memory>
#include <string>
#include <vector>

#include "FGFDMExec.h"
#include "initialization/FGInitialCondition.h"
#include "input_output/FGGroundCallback.h"
#include "input_output/FGPropertyManager.h"
#include "math/FGColumnVector3.h"
#include "math/FGLocation.h"
#include "models/FGGroundReactions.h"
#include "models/FGInertial.h"
#include "models/FGLGear.h"

using namespace emscripten;

// The ground under the aircraft as a tilted plane, so a sloped runway pushes back along its own
// normal: the aircraft sits nose-up on an upslope and rolls back down it with the brakes off.
// JSBSim's default ground is level everywhere at the terrain elevation. Here that elevation
// (set through position/terrain-elevation-asl-ft as before) applies at a reference point, and the
// height changes away from it by the slope north and east (feet per foot), both set from
// JavaScript each frame with the reference at the aircraft. With no slope it is the default ground.
class SlopedGround : public JSBSim::FGGroundCallback {
 public:
  SlopedGround(double semimajor, double semiminor) : a_(semimajor), b_(semiminor) {}

  double GetAGLevel(double, const JSBSim::FGLocation& location, JSBSim::FGLocation& contact,
                    JSBSim::FGColumnVector3& normal, JSBSim::FGColumnVector3& velocity,
                    JSBSim::FGColumnVector3& angularVelocity) const override {
    velocity.InitMatrix();
    angularVelocity.InitMatrix();
    JSBSim::FGLocation here = location;
    here.SetEllipse(a_, b_);
    const double lat = here.GetGeodLatitudeRad();
    const double lon = here.GetLongitude();
    // Offsets from the reference point in feet (a few meters at most: a flat-earth step is exact
    // enough).
    const double north = (lat - refLatitude_) * a_;
    const double east = std::remainder(lon - refLongitude_, 2 * M_PI) * a_ * std::cos(refLatitude_);
    const double height = elevation_ + slopeNorth_ * north + slopeEast_ * east;
    const double sinLat = std::sin(lat), cosLat = std::cos(lat);
    const double sinLon = std::sin(lon), cosLon = std::cos(lon);
    const JSBSim::FGColumnVector3 up(cosLat * cosLon, cosLat * sinLon, sinLat);
    const JSBSim::FGColumnVector3 toNorth(-sinLat * cosLon, -sinLat * sinLon, cosLat);
    const JSBSim::FGColumnVector3 toEast(-sinLon, cosLon, 0.0);
    // The plane rises by slope per foot north and east: its normal leans the other way.
    normal = up - toNorth * slopeNorth_ - toEast * slopeEast_;
    normal.Normalize();
    contact.SetEllipse(a_, b_);
    contact.SetPositionGeodetic(lon, lat, height);
    // Height above the plane, measured vertically (JSBSim projects it onto the normal itself).
    return here.GetGeodAltitude() - height;
  }

  void SetTerrainElevation(double h) override { elevation_ = h; }
  void SetEllipse(double semimajor, double semiminor) override {
    a_ = semimajor;
    b_ = semiminor;
  }

  void setPlane(double latitude, double longitude, double slopeNorth, double slopeEast) {
    refLatitude_ = latitude;
    refLongitude_ = longitude;
    slopeNorth_ = slopeNorth;
    slopeEast_ = slopeEast;
  }

 private:
  double a_, b_;
  double elevation_ = 0.0;
  double refLatitude_ = 0.0, refLongitude_ = 0.0;
  double slopeNorth_ = 0.0, slopeEast_ = 0.0;
};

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
    auto inertial = fdm_->GetInertial();
    ground_ = new SlopedGround(inertial->GetSemimajor(), inertial->GetSemiminor());
    inertial->SetGroundCallback(ground_);  // JSBSim owns it from here
  }

  // The ground's slope around the point (radians) whose height is the terrain elevation:
  // rise per unit distance north and east (0, 0 = level).
  void setGroundPlane(double latitude, double longitude, double slopeNorth, double slopeEast) {
    ground_->setPlane(latitude, longitude, slopeNorth, slopeEast);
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
  SlopedGround* ground_ = nullptr;  // owned by JSBSim's FGInertial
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
      .function("gearWow", &JSBSimBridge::gearWow)
      .function("setGroundPlane", &JSBSimBridge::setGroundPlane);
}
