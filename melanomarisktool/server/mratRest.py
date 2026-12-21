import math
import os
import sys
import json
import logging
from flask import Flask, Response, request, jsonify, send_from_directory, redirect, jsonify
from MratConstants import MratConstants

app = Flask(__name__)
logging.basicConfig(level=logging.DEBUG)

class MelanomaRiskAssessmentTool:
    @staticmethod
    def buildFailure(message):
        if isinstance(message, str):
            response = jsonify(message=message, errorType="message", success=False)
        else:
            message['success'] = False
            response = jsonify(message)
        response.mimetype = 'application/json'
        response.status_code = 400
        return response

    @staticmethod
    def buildSuccess(message):
        if (isinstance(message, str)):
            response = jsonify(message=message, success=True)
        else:
            message['success'] = True
            response = jsonify(message)
        response.mimetype = 'application/json'
        response.status_code = 200
        return response

    @staticmethod
    def validateInput(parameters):
        try:
            logging.debug("The number of parameters from the View Tier are " + str(len(parameters)))
            logging.debug("parameters from the view tier are: " + str(parameters))

            for field in parameters:
                parameters[field] = parameters[field]
            requiredParameters = ['race', 'age']
            errorObject = {'missing':[], 'nonnumeric': []}
            region = None
            if parameters['region'] == '':
                errorObject['missing'] += ['region']
            elif isinstance(MratConstants.RegionIndex[parameters['region']], dict):
                if parameters['county'] == '':
                    errorObject['missing'] += ['county']
                else:
                    region = MratConstants.RegionIndex[parameters['region']][parameters['county']]
            else:
                region = MratConstants.RegionIndex[parameters['region']]

            if parameters['gender'] == 'Male':
                sex = 0
                requiredParameters += ['sunburn', 'complexion', 'big-moles', 'small-moles', 'freckling', 'damage']
            elif (parameters['gender'] == 'Female'):
                sex = 1
                requiredParameters += ['complexion', 'tan', 'small-moles', 'freckling']
            else:
                errorObject['missing'] += ['gender']
            for required in requiredParameters:
                if required not in parameters or parameters[required] == "":
                    errorObject['missing'].append(required)
                elif not parameters[required].isnumeric():
                    errorObject['nonnumeric'].append(required)
            if 'age' not in errorObject['missing'] and 'age' not in errorObject['nonnumeric']:
                age = int(parameters['age'] )
                if (age < 20 or age > 70):
                    errorObject['message'] = "This tool cannot be used to assess risk for those under the age of 20 or over the age of 70."

            if len(errorObject['missing'] ) > 0 :
                message = "Values are missing for " + ", ".join(errorObject['missing'] )
                if len(errorObject['nonnumeric'] ) > 0:
                    message += " \n and the following was found to be a non-numeric value"
                raise KeyError(message)

            return age, sex, region
        except Exception as e:
            exc_type, exc_obj, exc_tb = sys.exc_info()
            fname = os.path.split(exc_tb.tb_frame.f_code.co_filename)[1]
            print(("EXCEPTION------------------------------", e, exc_type, fname, exc_tb.tb_lineno))
            raise

    @staticmethod
    def getAbsoluteRisk(parameters, age, sex, region):
        try:
            sex = None
            if parameters['gender'] == 'Male':
                sex = 0
            elif (parameters['gender'] == 'Female'):
                sex = 1

            r = 1
            if sex == 0:
                r *= MratConstants.SUNBURN[int(parameters['sunburn'] )]
                r *= MratConstants.MALE_COMPLEXION[int(parameters['complexion'] )]
                r *= MratConstants.BIG_MOLES[int(parameters['big-moles'] )]
                r *= MratConstants.MALE_SMALL_MOLES[int(parameters['small-moles'] )]
                r *= MratConstants.MALE_FRECKLING[int(parameters['freckling'] )]
                r *= MratConstants.DAMAGE[int(parameters['damage'] )]
            else:
                r *= MratConstants.TAN[int(parameters['tan'] )]
                r *= MratConstants.FEMALE_COMPLEXION[int(parameters['complexion'] )]
                r *= MratConstants.FEMALE_SMALL_MOLES[int(parameters['small-moles'] )]
                r *= MratConstants.FEMALE_FRECKLING[int(parameters['freckling'] )]
            ageIndex = int((age-20)/5)
            t1 = ageIndex*5+20
            t2 = t1+5
            h11 = MratConstants.SEX[sex]*MratConstants.INCIDENCE[sex][ageIndex][region]
            h21 = MratConstants.MORTALITY[sex][ageIndex]
            risk = h11*r*(1-math.exp((age-t2)*(h11*r+h21)))/(h11*r+h21)
            if age != t1:
                h12 = MratConstants.SEX[sex]*MratConstants.INCIDENCE[sex][ageIndex+1][region]
                h22 = MratConstants.MORTALITY[sex][ageIndex+1]
                risk += h12*r*math.exp((age-t2)*(h11*r+h21))*(1-math.exp((t1-age)*(h12*r+h22)))/(h12*r+h22)
            # Whole hundredths of a percent, so that the figure per thousand is worked
            # out without floating point and a half is always rounded up
            hundredths = round(risk*10000)
            risk = hundredths/100
            logging.debug("The calculated risk is " + str(risk))
            ratio = (hundredths + 5) // 10
            regionKey = ""
            for key, value in list(MratConstants.RegionIndex.items()):
                if value == region:
                    regionKey = key
                    if value != 1:
                        regionKey = regionKey + "ern"

            results={}
            results['risk']=risk
            results['gender']=str(parameters['gender'] ).lower()
            results['regionKey']=regionKey
            results['ratio']=int(ratio)
            json_data=json.dumps(results)
            logging.debug("Risk calculation completed successfully")
            return json_data
        except Exception as e:
            exc_type, exc_obj, exc_tb = sys.exc_info()
            fname = os.path.split(exc_tb.tb_frame.f_code.co_filename)[1]
            print(("EXCEPTION------------------------------", e, exc_type, fname, exc_tb.tb_lineno))
            raise

    @app.route('/api/ping', methods=['GET'], strict_slashes=False)
    def ping():
        return "true"
    
    @app.route('/api/version-info', methods=['GET'])
    def version_info():
        return jsonify({
            "lastUpdated": os.getenv("LAST_UPDATED", "N/A"),
            "version": os.getenv("RELEASE_VERSION", "N/A")
        })

    @app.route('/calculate', methods=['POST'] )
    def mratRisk():
        try:
            logging.debug("-------------- Entering mratRisk function")
            parameters = dict(request.form)
            age, sex, region = MelanomaRiskAssessmentTool.validateInput(parameters)
            message = MelanomaRiskAssessmentTool.getAbsoluteRisk(parameters, age, sex, region)

            return MelanomaRiskAssessmentTool.buildSuccess(message)
        except Exception as e:
            exc_type, exc_obj, exc_tb = sys.exc_info()
            fname = os.path.split(exc_tb.tb_frame.f_code.co_filename)[1]
            print(("EXCEPTION------------------------------", e, exc_type, fname, exc_tb.tb_lineno))
            return MelanomaRiskAssessmentTool.buildFailure("An internal error occurred while calculating risk. Please try again.")
        except KeyError as e:
            exc_type, exc_obj, exc_tb = sys.exc_info()
            fname = os.path.split(exc_tb.tb_frame.f_code.co_filename)[1]
            print(("EXCEPTION------------------------------", e, exc_type, fname, exc_tb.tb_lineno))
            return MelanomaRiskAssessmentTool.buildFailure("An internal error occurred while calculating risk. Please try again.")

    def __init__(self, port, debug):
        app.run(host='0.0.0.0', port=port, debug=debug)

if __name__ == '__main__':
  import argparse
  parser = argparse.ArgumentParser()
  parser.add_argument("-p", dest="port_number", default="8030", help="Sets the Port", type=int)
  parser.add_argument("--debug", dest="debug", action="store_true")
  args = parser.parse_args()

  #port_num = int(args.port_number);
  #MelanomaRiskAssessmentTool(port_num, args.debug)
  
  app.add_url_rule('/', 'root', lambda: redirect('/index.html'))
  app.add_url_rule('/<path:path>', 'client', lambda path: send_from_directory("../client", path))
  app.add_url_rule('/rat-commons/<path:path>', 'rat-commons', lambda path: send_from_directory("../../rat-commons", path))
  #app.run(host='0.0.0.0', port=args.port, debug=args.debug)
  port_num = int(args.port_number);
  MelanomaRiskAssessmentTool(port_num, args.debug)
