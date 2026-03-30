# Floor Plan to 3D Model Generator
This project converts 2D floor plan images into interactive 3D models, including walls, doors, and windows. It provides a complete pipeline from image processing to 3D visualization in the browser.


## Overview
The system processes a floor plan image through multiple stages to extract structural elements and generate a 3D representation. The final model is rendered using a web-based viewer with interactive controls.

## Features
* Upload and process 2D floor plan images
* Detection of walls, doors, and windows
* Geometry extraction and normalization
* Conversion of 2D data into a 3D model (GLB format)
* Web-based 3D visualization using Three.js
* Material estimation and bill of quantities
* Explanation of design decisions using AI

## Project Structure
ps2/
├── frontend/          # React/Next.js frontend with Three.js viewer
├── backend/           # FastAPI backend with processing pipeline
├── contracts/         # Optional blockchain payment module
├── docker-compose.yml
└── README.md

## Pipeline Stages
1. Stage 1: Image preprocessing (noise removal, thresholding, edge detection)
2. Stage 2: Detection of walls, doors, and windows
3. Stage 3: Geometry processing and normalization
4. Stage 4A: 3D model generation using extrusion
5. Stage 4B: Material estimation and cost analysis
6. Stage 5: Explanation of results

## Workflow
Input Image
   ↓
Preprocessing
   ↓
Detection
   ↓
Geometry Processing
   ↓
3D Model Generation (.glb)
   ↓
Web Visualization (Three.js)

## Technology Stack
### Frontend
* React / Next.js
* Three.js
### Backend
* FastAPI
* OpenCV
* NumPy
* Trimesh

## Installation and Setup
### Clone the repository
git clone https://github.com/your-username/ps2.git
cd ps2

### Backend setup
cd backend
pip install -r requirements.txt
uvicorn main:app --reload

### Frontend setup
cd frontend
npm install
npm install three
npm run dev

## Application Access
* Frontend: http://localhost:3000
* Backend: http://localhost:8000

## Output Files
backend/outputs/
├── stage1_*.png
├── geometry.json
├── geometry_clean.json
└── model.glb

## 3D Viewer Controls
* Mouse drag: rotate the model
* Scroll: zoom in and out
* Right-click drag: pan the view

## Future Improvements
* Improved detection using deep learning models (e.g., YOLO)
* First-person walkthrough inside the generated model
* Material textures and rendering enhancements
* Accurate real-world scaling
* Automatic room labeling

## Contributing
Contributions are welcome. Please open an issue to discuss major changes before submitting a pull request.

## License
This project is licensed under the MIT License.

## Author
Developed as part of a structured pipeline for floor plan analysis and 3D visualization.
